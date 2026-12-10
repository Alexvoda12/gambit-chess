package com.gambit.chess.wear;

import android.content.pm.PackageManager;
import android.os.Bundle;
import android.util.Log;

import androidx.fragment.app.FragmentActivity;
import androidx.wear.ambient.AmbientModeSupport;

/**
 * Native Wear OS entry point.
 *
 * The game is intentionally a single screen: a board, a compact status line,
 * a menu, and the watch's own back gesture. Ambient mode is delegated to the
 * Wear support library so the OLED panel can dim without keeping the CPU awake.
 */
public final class MainActivity extends FragmentActivity
        implements AmbientModeSupport.AmbientCallbackProvider, GameController.Listener {
    private static final String TAG = "GambitWear";

    private ChessView view;
    private GameController game;
    private WatchSettings settings;
    private WearSyncClient sync;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // The watch emulator/phone emulator can lack the wearable shared
        // library. Ambient support is only attached on real watch hardware.
        if (getPackageManager().hasSystemFeature(PackageManager.FEATURE_WATCH)) {
            try {
                AmbientModeSupport.attach(this);
            } catch (IllegalStateException e) {
                Log.w(TAG, "Ambient mode unavailable", e);
            }
        }

        settings = new WatchSettings(this);
        game = new GameController(this, settings, this);
        view = new ChessView(this, game, settings);
        sync = new WearSyncClient(this, settings, game, new WearSyncClient.Listener() {
            @Override
            public void onSyncStatus(String status) {
                if (view != null) view.setSyncStatus(syncLabel(status),
                        WearSyncClient.STATUS_CONNECTED.equals(status));
            }

            @Override
            public void onRemoteState() {
                if (view != null) view.onRemoteState();
            }
        });
        settings.setOnChanged(() -> {
            if (sync != null) sync.publishSoon();
        });
        view.setSyncAction(() -> {
            if (sync != null) sync.syncNow();
        });
        setContentView(view);
        sync.start();
    }

    private static String syncLabel(String status) {
        if (WearSyncClient.STATUS_CONNECTED.equals(status)) return "телефон";
        if (WearSyncClient.STATUS_SYNCING.equals(status)) return "обмен…";
        if (WearSyncClient.STATUS_UNAVAILABLE.equals(status)) return "нет Play Services";
        return "нет связи";
    }

    @Override
    public AmbientModeSupport.AmbientCallback getAmbientCallback() {
        return new AmbientModeSupport.AmbientCallback() {
            @Override
            public void onEnterAmbient(Bundle ambientDetails) {
                super.onEnterAmbient(ambientDetails);
                if (view != null) view.setAmbient(true);
            }

            @Override
            public void onUpdateAmbient() {
                super.onUpdateAmbient();
                if (view != null) view.invalidate();
            }

            @Override
            public void onExitAmbient() {
                super.onExitAmbient();
                if (view != null) view.setAmbient(false);
            }
        };
    }

    @Override
    public void onGameChanged() {
        if (view != null) view.onGameChanged();
        if (sync != null) sync.publishSoon();
    }

    @Override
    public void onEngineProgress(int depth) {
        if (view != null) view.invalidate();
    }

    @Override
    public void onEngineError(String message) {
        Log.w(TAG, message == null ? "Stockfish error" : message);
        if (view != null) view.invalidate();
    }

    @Override
    public void onBackPressed() {
        if (view != null && view.handleBack()) return;
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (sync != null) {
            sync.stop();
            sync = null;
        }
        if (game != null) game.close();
        super.onDestroy();
    }
}
