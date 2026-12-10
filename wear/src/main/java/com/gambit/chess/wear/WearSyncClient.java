package com.gambit.chess.wear;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.wearable.Asset;
import com.google.android.gms.wearable.DataClient;
import com.google.android.gms.wearable.DataEvent;
import com.google.android.gms.wearable.DataEventBuffer;
import com.google.android.gms.wearable.DataItem;
import com.google.android.gms.wearable.DataMap;
import com.google.android.gms.wearable.DataMapItem;
import com.google.android.gms.wearable.MessageClient;
import com.google.android.gms.wearable.Node;
import com.google.android.gms.wearable.NodeClient;
import com.google.android.gms.wearable.PutDataMapRequest;
import com.google.android.gms.wearable.Wearable;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;

/**
 * Google Play services Wearable Data Layer bridge for the watch side.
 *
 * The watch publishes its current game and settings as a small DataItem and
 * receives the phone's full saved state as a gzipped Asset. No web or account
 * configuration is needed; both APKs share the Gambit package and signer.
 */
final class WearSyncClient {
    interface Listener {
        void onSyncStatus(String status);
        void onRemoteState();
    }

    private static final String TAG = "GambitWearSync";
    private static final String PHONE_PATH = "/gambit/phone_state";
    private static final String WATCH_PATH = "/gambit/watch_state";
    private static final String REQUEST_PATH = "/gambit/request";
    static final String STATUS_CONNECTED = "connected";
    static final String STATUS_DISCONNECTED = "disconnected";
    static final String STATUS_SYNCING = "syncing";
    static final String STATUS_UNAVAILABLE = "unavailable";

    private final Context context;
    private final Listener listener;
    private final WatchSettings settings;
    private final GameController game;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final DataClient.OnDataChangedListener dataListener = this::onDataChanged;

    private DataClient dataClient;
    private MessageClient messageClient;
    private NodeClient nodeClient;
    private String status = STATUS_DISCONNECTED;
    private String lastPublished = "";
    private long lastPhoneUpdatedAt;
    private boolean started;
    private boolean applyingRemote;
    private final Runnable publishTask = () -> publishNow(false);

    WearSyncClient(Context context, WatchSettings settings, GameController game,
                   Listener listener) {
        this.context = context.getApplicationContext();
        this.settings = settings;
        this.game = game;
        this.listener = listener;
    }

    void start() {
        if (started) return;
        started = true;
        if (!available()) {
            setStatus(STATUS_UNAVAILABLE);
            return;
        }
        try {
            dataClient = Wearable.getDataClient(context);
            messageClient = Wearable.getMessageClient(context);
            nodeClient = Wearable.getNodeClient(context);
            dataClient.addListener(dataListener);
            readPhoneState();
            requestPhoneState();
            if (settings.hasDirty()) publishSoon();
            refreshNodes();
        } catch (RuntimeException e) {
            Log.w(TAG, "Data Layer unavailable", e);
            setStatus(STATUS_UNAVAILABLE);
        }
    }

    void stop() {
        if (!started) return;
        started = false;
        main.removeCallbacks(publishTask);
        try {
            if (dataClient != null) dataClient.removeListener(dataListener);
        } catch (RuntimeException e) {
            Log.w(TAG, "Could not detach Data Layer listener", e);
        }
        dataClient = null;
        messageClient = null;
        nodeClient = null;
    }

    void publishSoon() {
        if (!started || applyingRemote) return;
        main.removeCallbacks(publishTask);
        main.postDelayed(publishTask, 650L);
    }

    void syncNow() {
        if (!available()) {
            setStatus(STATUS_UNAVAILABLE);
            return;
        }
        setStatus(STATUS_SYNCING);
        requestPhoneState();
        readPhoneState();
        publishNow(true);
    }

    String status() {
        return status;
    }

    private boolean available() {
        try {
            return GoogleApiAvailability.getInstance()
                    .isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private void publishNow(boolean force) {
        if (dataClient == null || applyingRemote) return;
        try {
            JSONObject settingsJson = settings.toJson();
            JSONObject gameJson = game.toSyncJson();
            String fingerprint = settingsJson.toString() + "|" + gameJson.toString();
            if (!force && fingerprint.equals(lastPublished)) return;
            lastPublished = fingerprint;

            JSONObject out = new JSONObject();
            out.put("v", 1);
            out.put("updatedAt", System.currentTimeMillis());
            out.put("settings", settingsJson);
            out.put("game", gameJson);
            String json = out.toString();

            PutDataMapRequest request = PutDataMapRequest.create(WATCH_PATH);
            DataMap map = request.getDataMap();
            map.putString("json", json);
            map.putLong("updatedAt", System.currentTimeMillis());
            map.putString("source", "watch");
            request.setUrgent();
            dataClient.putDataItem(request.asPutDataRequest())
                    .addOnSuccessListener(item -> {
                        settings.clearDirty();
                        setStatus(STATUS_CONNECTED);
                    })
                    .addOnFailureListener(e -> {
                        lastPublished = "";
                        setStatus(STATUS_DISCONNECTED);
                    });
        } catch (Exception e) {
            Log.w(TAG, "Could not publish watch state", e);
        }
    }

    private void readPhoneState() {
        if (dataClient == null) return;
        dataClient.getDataItem(Uri.parse(PHONE_PATH))
                .addOnSuccessListener(item -> readPhoneItem(item))
                .addOnFailureListener(e -> Log.w(TAG, "Could not read phone state", e));
    }

    private void onDataChanged(DataEventBuffer events) {
        try {
            for (DataEvent event : events) {
                if (event.getType() != DataEvent.TYPE_CHANGED) continue;
                if (!PHONE_PATH.equals(event.getDataItem().getUri().getPath())) continue;
                readPhoneItem(event.getDataItem());
            }
        } finally {
            events.release();
        }
    }

    private void readPhoneItem(DataItem item) {
        if (item == null || dataClient == null) return;
        DataMap map = DataMapItem.fromDataItem(item).getDataMap();
        long updatedAt = map.getLong("updatedAt", 0L);
        if (updatedAt <= lastPhoneUpdatedAt) return;
        Asset asset = map.getAsset("state");
        if (asset == null) return;
        dataClient.getFdForAsset(asset)
                .addOnSuccessListener(response -> {
                    try (InputStream raw = response.getInputStream();
                         GZIPInputStream gzip = new GZIPInputStream(raw)) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        byte[] buffer = new byte[8192];
                        int read;
                        while ((read = gzip.read(buffer)) >= 0) out.write(buffer, 0, read);
                        lastPhoneUpdatedAt = updatedAt;
                        applyPhoneState(out.toString(StandardCharsets.UTF_8.name()));
                    } catch (Exception e) {
                        Log.w(TAG, "Could not read phone state asset", e);
                    }
                })
                .addOnFailureListener(e -> Log.w(TAG, "Could not open phone state asset", e));
    }

    private void applyPhoneState(String json) {
        try {
            JSONObject state = new JSONObject(json);
            applyingRemote = true;
            settings.setRemoteApply(true);
            try {
                settings.applyFromPhone(state);
                game.importFromPhone(state);
            } finally {
                settings.setRemoteApply(false);
                applyingRemote = false;
            }
            setStatus(STATUS_CONNECTED);
            main.post(listener::onRemoteState);
        } catch (Exception e) {
            Log.w(TAG, "Could not apply phone state", e);
        }
    }

    private void requestPhoneState() {
        if (nodeClient == null || messageClient == null) return;
        nodeClient.getConnectedNodes().addOnSuccessListener(nodes -> {
            for (Node node : nodes) {
                try {
                    messageClient.sendMessage(node.getId(), REQUEST_PATH, new byte[0]);
                } catch (RuntimeException e) {
                    Log.w(TAG, "Could not request phone state", e);
                }
            }
        });
    }

    private void refreshNodes() {
        if (nodeClient == null) return;
        nodeClient.getConnectedNodes()
                .addOnSuccessListener(nodes -> setStatus(nodes.isEmpty()
                        ? STATUS_DISCONNECTED : STATUS_CONNECTED))
                .addOnFailureListener(e -> setStatus(STATUS_DISCONNECTED));
    }

    private void setStatus(String next) {
        if (next == null || next.equals(status)) return;
        status = next;
        main.post(() -> listener.onSyncStatus(next));
    }
}
