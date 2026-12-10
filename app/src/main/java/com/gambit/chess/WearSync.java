package com.gambit.chess;

import android.content.Context;
import android.content.SharedPreferences;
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
import com.google.android.gms.wearable.DataMap;
import com.google.android.gms.wearable.DataMapItem;
import com.google.android.gms.wearable.MessageClient;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.NodeClient;
import com.google.android.gms.wearable.PutDataMapRequest;
import com.google.android.gms.wearable.Wearable;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPOutputStream;

/**
 * Google Play services Wearable Data Layer bridge for the phone side.
 *
 * The phone owns the full Gambit state. It writes a compact gzipped snapshot
 * for the watch and receives the watch's current game and settings. The data
 * layer survives while either app is closed, so a later launch can catch up.
 */
final class WearSync {
    interface Listener {
        void onStatus(String status);
        void onWatchState(String json);
    }

    private static final String TAG = "GambitWearSync";
    private static final String PREFS = "gambit_wear_sync";
    private static final String KEY_LAST_WATCH = "last_watch_updated_at";
    static final String PHONE_PATH = "/gambit/phone_state";
    static final String WATCH_PATH = "/gambit/watch_state";
    static final String REQUEST_PATH = "/gambit/request";
    static final String STATUS_CONNECTED = "connected";
    static final String STATUS_DISCONNECTED = "disconnected";
    static final String STATUS_SYNCING = "syncing";
    static final String STATUS_UNAVAILABLE = "unavailable";

    private final Context context;
    private final Listener listener;
    private final SharedPreferences syncPrefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final DataClient.OnDataChangedListener dataListener = this::onDataChanged;
    private final MessageClient.OnMessageReceivedListener messageListener = this::onMessageReceived;

    private DataClient dataClient;
    private MessageClient messageClient;
    private NodeClient nodeClient;
    private String lastStatus = "";
    private long lastWatchUpdatedAt;
    private boolean started;

    WearSync(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
        this.syncPrefs = this.context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long saved = syncPrefs.getLong(KEY_LAST_WATCH, 0L);
        // The phone is the source of truth for settings. On a fresh install,
        // ignore an old watch DataItem rather than overwriting the phone with
        // defaults; the next user change on the watch is newer and is applied.
        lastWatchUpdatedAt = saved != 0L ? saved : System.currentTimeMillis() - 300_000L;
        if (saved == 0L) syncPrefs.edit().putLong(KEY_LAST_WATCH, lastWatchUpdatedAt).apply();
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
            messageClient.addListener(messageListener);
            publishCached();
            readWatchState(null);
            refreshNodes();
        } catch (RuntimeException e) {
            Log.w(TAG, "Data Layer unavailable", e);
            setStatus(STATUS_UNAVAILABLE);
        }
    }

    void stop() {
        if (!started) return;
        started = false;
        try {
            if (dataClient != null) dataClient.removeListener(dataListener);
            if (messageClient != null) messageClient.removeListener(messageListener);
        } catch (RuntimeException e) {
            Log.w(TAG, "Could not detach Data Layer listeners", e);
        }
        dataClient = null;
        messageClient = null;
        nodeClient = null;
    }

    void pushPhoneState(String json) {
        if (json == null || json.isEmpty()) return;
        writeCache(json);
        publishPhoneState(json);
    }

    void syncNow() {
        if (!available()) {
            setStatus(STATUS_UNAVAILABLE);
            return;
        }
        setStatus(STATUS_SYNCING);
        publishCached();
        readWatchState(this::refreshNodes);
    }

    String status() {
        return lastStatus.isEmpty() ? STATUS_DISCONNECTED : lastStatus;
    }

    private boolean available() {
        try {
            return GoogleApiAvailability.getInstance()
                    .isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private void publishCached() {
        String cached = readCache();
        if (cached != null && !cached.isEmpty()) publishPhoneState(cached);
    }

    private void publishPhoneState(String json) {
        if (dataClient == null || json == null || json.isEmpty()) return;
        setStatus(STATUS_SYNCING);
        try {
            byte[] compressed = gzip(json.getBytes(StandardCharsets.UTF_8));
            PutDataMapRequest request = PutDataMapRequest.create(PHONE_PATH);
            DataMap map = request.getDataMap();
            map.putAsset("state", Asset.createFromBytes(compressed));
            map.putLong("updatedAt", System.currentTimeMillis());
            map.putString("source", "phone");
            request.setUrgent();
            dataClient.putDataItem(request.asPutDataRequest())
                    .addOnSuccessListener(item -> setStatus(STATUS_CONNECTED))
                    .addOnFailureListener(e -> {
                        Log.w(TAG, "Phone state publish failed", e);
                        setStatus(STATUS_DISCONNECTED);
                    });
        } catch (IOException | RuntimeException e) {
            Log.w(TAG, "Could not publish phone state", e);
            setStatus(STATUS_DISCONNECTED);
        }
    }

    private void readWatchState(Runnable after) {
        if (dataClient == null) {
            if (after != null) after.run();
            return;
        }
        dataClient.getDataItem(Uri.parse(WATCH_PATH))
                .addOnSuccessListener(item -> {
                    if (item != null) deliverWatch(DataMapItem.fromDataItem(item).getDataMap());
                    if (after != null) after.run();
                })
                .addOnFailureListener(e -> {
                    Log.w(TAG, "Could not read watch state", e);
                    if (after != null) after.run();
                });
    }

    private void onDataChanged(DataEventBuffer events) {
        try {
            for (DataEvent event : events) {
                if (event.getType() != DataEvent.TYPE_CHANGED) continue;
                if (!WATCH_PATH.equals(event.getDataItem().getUri().getPath())) continue;
                deliverWatch(DataMapItem.fromDataItem(event.getDataItem()).getDataMap());
            }
        } finally {
            events.release();
        }
    }

    private void deliverWatch(DataMap map) {
        String json = map.getString("json", "");
        long updatedAt = map.getLong("updatedAt", 0L);
        if (json.isEmpty() || updatedAt <= lastWatchUpdatedAt) return;
        lastWatchUpdatedAt = updatedAt;
        syncPrefs.edit().putLong(KEY_LAST_WATCH, updatedAt).apply();
        main.post(() -> listener.onWatchState(json));
        setStatus(STATUS_CONNECTED);
    }

    private void onMessageReceived(MessageEvent event) {
        if (REQUEST_PATH.equals(event.getPath())) publishCached();
    }

    private void refreshNodes() {
        if (nodeClient == null) return;
        nodeClient.getConnectedNodes()
                .addOnSuccessListener(nodes -> setStatus(nodes.isEmpty()
                        ? STATUS_DISCONNECTED : STATUS_CONNECTED))
                .addOnFailureListener(e -> setStatus(STATUS_DISCONNECTED));
    }

    private void setStatus(String status) {
        if (status == null || status.equals(lastStatus)) return;
        lastStatus = status;
        main.post(() -> listener.onStatus(status));
    }

    private File cacheFile() {
        return new File(context.getFilesDir(), "wear-phone-state.json");
    }

    private void writeCache(String json) {
        try (FileOutputStream out = new FileOutputStream(cacheFile())) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.w(TAG, "Could not cache phone state", e);
        }
    }

    private String readCache() {
        File file = cacheFile();
        if (!file.isFile()) return null;
        try (FileInputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) >= 0) out.write(buffer, 0, read);
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (IOException e) {
            Log.w(TAG, "Could not read cached phone state", e);
            return null;
        }
    }

    private static byte[] gzip(byte[] input) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (OutputStream gzip = new GZIPOutputStream(out)) {
            gzip.write(input);
        }
        return out.toByteArray();
    }
}
