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
        setContentView(view);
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
        if (game != null) game.close();
        super.onDestroy();
    }
}
