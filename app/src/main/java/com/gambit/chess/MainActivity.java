package com.gambit.chess;

import android.Manifest;
import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Log;
import android.view.View;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String TAG = "Gambit";
    private static final String APP_HOST = "app.gambit.local";
    private static final String START_URL = "https://" + APP_HOST + "/index.html";
    private static final String BG = "#1D1C19";
    private static final int NOTIFICATION_PERMISSION_REQUEST = 41;
    static volatile boolean isVisible = false;

    private WebView webView;
    private StockfishEngine stockfish;
    private StockfishEngine botStockfish;
    private WearSync wearSync;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.parseColor(BG));
        getWindow().setNavigationBarColor(Color.parseColor(BG));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setNavigationBarContrastEnforced(false);
        }
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor(BG));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(false);
        settings.setLoadWithOverviewMode(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setTextZoom(100);
        settings.setGeolocationEnabled(false);
        settings.setSaveFormData(false);

        stockfish = new StockfishEngine(new File(getApplicationInfo().nativeLibraryDir, "libstockfish.so"));
        // Bot replies get their own process so review analysis can never cancel
        // a move that is already being calculated.
        botStockfish = new StockfishEngine(new File(getApplicationInfo().nativeLibraryDir, "libstockfish.so"));
        GambitNotifications.ensureChannel(this);
        wearSync = new WearSync(this, new WearSync.Listener() {
            @Override
            public void onStatus(String status) {
                runJs("window.GambitSync&&GambitSync.nativeStatus(" + JSONObject.quote(status) + ")");
            }

            @Override
            public void onWatchState(String json) {
                runJs("window.GambitSync&&GambitSync.applyWatch(" + JSONObject.quote(json) + ")");
            }
        });

        webView.addJavascriptInterface(new NativeBridge(), "GambitNative");
        webView.setWebViewClient(new LocalAssetClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                Log.d(TAG, message.message() + " @" + message.lineNumber());
                return true;
            }
        });

        setContentView(webView);
        webView.loadUrl(START_URL);
    }

    private boolean isAppUrl(Uri uri) {
        return uri != null && APP_HOST.equals(uri.getHost());
    }

    /** Serve bundled assets from a stable https origin so localStorage and fonts behave like a real site. */
    private WebResourceResponse serveAsset(Uri uri) {
        String path = uri.getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
        if (path.startsWith("/")) path = path.substring(1);
        if (path.isEmpty() || path.contains("..")) return notFound();

        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");

        InputStream stream = null;
        try {
            stream = getAssets().open(path);
        } catch (IOException ignored) {
            return notFound();
        }
        String mime = mimeFor(path);
        String encoding = isTextMime(mime) ? "UTF-8" : null;
        return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
    }

    private WebResourceResponse notFound() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                404,
                "Not Found",
                headers,
                new ByteArrayInputStream("Not found".getBytes(StandardCharsets.UTF_8)));
    }

    private static boolean isTextMime(String mime) {
        return mime.startsWith("text/")
                || "application/javascript".equals(mime)
                || "application/json".equals(mime)
                || "image/svg+xml".equals(mime);
    }

    private static String mimeFor(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".otf")) return "font/otf";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private class LocalAssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isAppUrl(uri)) return serveAsset(uri);
            return null;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !isAppUrl(request.getUrl());
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return url == null || !url.startsWith("https://" + APP_HOST + "/");
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
            Log.w(TAG, "WebView error: " + error.getDescription() + " for " + request.getUrl());
        }
    }

    private void runJs(String script) {
        if (webView == null) return;
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(script, null);
        });
    }

    private class NativeBridge {
        private volatile String activeReviewRequestId = "";
        private volatile String activeBenchmarkRequestId = "";
        private volatile String activeBotRequestId = "";

        @JavascriptInterface
        public void wearSyncStart() {
            if (wearSync != null) wearSync.start();
        }

        @JavascriptInterface
        public void wearSyncPush(String json) {
            if (wearSync != null) wearSync.pushPhoneState(json);
        }

        @JavascriptInterface
        public void wearSyncNow() {
            if (wearSync != null) wearSync.syncNow();
        }

        @JavascriptInterface
        public String wearSyncStatus() {
            return wearSync == null ? "" : wearSync.status();
        }

        @JavascriptInterface
        public void openExternalUrl(final String rawUrl) {
            if (rawUrl == null) return;
            try {
                Uri uri = Uri.parse(rawUrl);
                String host = uri.getHost();
                if (!"https".equals(uri.getScheme()) || host == null
                        || !("github.com".equals(host) || "www.gnu.org".equals(host))) return;
                runOnUiThread(() -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception e) {
                        Log.w(TAG, "open external link failed", e);
                    }
                });
            } catch (Exception e) {
                Log.w(TAG, "invalid external link", e);
            }
        }

        @JavascriptInterface
        public void copyText(final String text) {
            if (text == null) return;
            runOnUiThread(() -> {
                try {
                    ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (clipboard != null) {
                        clipboard.setPrimaryClip(ClipData.newPlainText("PGN", text));
                    }
                } catch (Exception e) {
                    Log.w(TAG, "copy failed", e);
                }
            });
        }

        @JavascriptInterface
        public void shareText(final String text) {
            if (text == null || text.isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(send, "Поделиться партией"));
                } catch (Exception e) {
                    Log.w(TAG, "share failed", e);
                }
            });
        }

        @JavascriptInterface
        public void savePgn(final String pgn) {
            if (pgn == null) return;
            new Thread(() -> {
                String message;
                try {
                    String name = "gambit-" + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()) + ".pgn";
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        savePgnToDownloads(name, pgn);
                        message = "PGN сохранён в Загрузки/Gambit";
                    } else {
                        File base = getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS);
                        if (base == null) base = getFilesDir();
                        File dir = new File(base, "Gambit");
                        if (!dir.exists() && !dir.mkdirs()) throw new IOException("mkdirs failed");
                        File file = new File(dir, name);
                        try (OutputStream out = new FileOutputStream(file)) {
                            out.write(pgn.getBytes(StandardCharsets.UTF_8));
                        }
                        message = "PGN сохранён: " + file.getAbsolutePath();
                    }
                } catch (Exception e) {
                    Log.w(TAG, "save pgn failed", e);
                    message = "Не удалось сохранить PGN";
                }
                final String toast = message;
                runOnUiThread(() -> Toast.makeText(MainActivity.this, toast, Toast.LENGTH_LONG).show());
            }, "gambit-pgn-save").start();
        }

        @TargetApi(Build.VERSION_CODES.Q)
        private void savePgnToDownloads(String name, String pgn) throws IOException {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, "application/x-chess-pgn");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Gambit");
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            ContentResolver resolver = getContentResolver();
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("insert failed");
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException("open failed");
                out.write(pgn.getBytes(StandardCharsets.UTF_8));
            }
            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
        }

        @JavascriptInterface
        public boolean analysisAvailable() {
            return stockfish != null && stockfish.isAvailable();
        }

        @JavascriptInterface
        public void analysisBenchmark(final String requestId) {
            if (requestId == null || requestId.isEmpty()) return;
            if (stockfish == null || !stockfish.isAvailable()) {
                emitReview("benchmarkError", "", requestId, "Stockfish не найден для этой архитектуры");
                return;
            }
            activeBenchmarkRequestId = requestId;
            stockfish.benchmark(new StockfishEngine.BenchmarkListener() {
                @Override
                public void onComplete(int nps) {
                    try {
                        JSONObject payload = new JSONObject();
                        payload.put("nps", nps);
                        emitReview("benchmark", "", requestId, payload);
                    } catch (JSONException ignored) {
                    }
                    if (requestId.equals(activeBenchmarkRequestId)) activeBenchmarkRequestId = "";
                }

                @Override
                public void onError(String message) {
                    emitReview("benchmarkError", "", requestId,
                            message == null ? "Ошибка бенчмарка Stockfish" : message);
                    if (requestId.equals(activeBenchmarkRequestId)) activeBenchmarkRequestId = "";
                }
            });
        }

        @JavascriptInterface
        public void analysisStart(final String requestJson) {
            if (stockfish == null || !stockfish.isAvailable()) {
                emitReview("error", "", "", "Stockfish не найден для этой архитектуры");
                return;
            }
            final String gameId;
            final String requestId;
            final JSONArray positions;
            final int depth;
            final int movetime;
            final int multipv;
            try {
                JSONObject request = new JSONObject(requestJson == null ? "{}" : requestJson);
                gameId = request.optString("gameId", "");
                requestId = request.optString("requestId", "");
                positions = request.optJSONArray("positions");
                depth = request.optInt("depth", 18);
                movetime = request.optInt("movetime", 320);
                multipv = request.optInt("multipv", 3);
                if (positions == null || positions.length() == 0) {
                    emitReview("error", gameId, requestId, "Нет позиций для разбора");
                    return;
                }
            } catch (JSONException e) {
                emitReview("error", "", "", "Некорректный запрос разбора");
                return;
            }

            activeReviewRequestId = requestId;
            stockfish.analyze(positions, depth, movetime, multipv, new StockfishEngine.Listener() {
                @Override
                public void onProgress(int done, int total, String bestMove, int currentDepth, int targetDepth,
                                       String scoreType, int score) {
                    try {
                        JSONObject payload = new JSONObject();
                        payload.put("done", done);
                        payload.put("total", total);
                        payload.put("bestMove", bestMove == null ? "" : bestMove);
                        payload.put("depth", currentDepth);
                        payload.put("targetDepth", targetDepth);
                        payload.put("scoreType", scoreType == null ? "cp" : scoreType);
                        payload.put("score", score);
                        emitReview("progress", gameId, requestId, payload);
                    } catch (JSONException ignored) {
                    }
                }

                @Override
                public void onPosition(JSONObject result) {
                    emitReview("position", gameId, requestId, result);
                }

                @Override
                public void onDone(boolean cancelled) {
                    try {
                        JSONObject payload = new JSONObject();
                        payload.put("cancelled", cancelled);
                        emitReview("done", gameId, requestId, payload);
                    } catch (JSONException ignored) {
                    }
                    if (requestId.equals(activeReviewRequestId)) activeReviewRequestId = "";
                }

                @Override
                public void onError(String message) {
                    emitReview("error", gameId, requestId, message == null ? "Ошибка движка" : message);
                    if (requestId.equals(activeReviewRequestId)) activeReviewRequestId = "";
                }
            });
        }

        @JavascriptInterface
        public void analysisCancel(final String requestId) {
            if (stockfish != null && requestId != null
                    && (requestId.equals(activeReviewRequestId) || requestId.equals(activeBenchmarkRequestId))) {
                stockfish.cancel();
            }
        }

        @JavascriptInterface
        public void analysisSetDepth(final String requestId, final int depth) {
            if (stockfish != null && requestId != null && requestId.equals(activeReviewRequestId)) {
                stockfish.setDepth(depth);
            }
        }

        @JavascriptInterface
        public boolean botAvailable() {
            return botStockfish != null && botStockfish.isAvailable();
        }

        @JavascriptInterface
        public void botSearchStart(final String requestJson) {
            if (botStockfish == null || !botStockfish.isAvailable()) {
                emitBot("error", "", "Stockfish не найден для этой архитектуры");
                return;
            }
            final String requestId;
            final String fen;
            final int depth;
            final int movetime;
            final int skill;
            final int multipv;
            try {
                JSONObject request = new JSONObject(requestJson == null ? "{}" : requestJson);
                requestId = request.optString("requestId", "");
                fen = request.optString("fen", "");
                depth = request.optInt("depth", 12);
                movetime = request.optInt("movetime", 900);
                skill = request.optInt("skill", -1);
                multipv = Math.max(1, Math.min(5, request.optInt("multipv", 1)));
                if (requestId.isEmpty() || fen.isEmpty()) {
                    emitBot("error", requestId, "Некорректный запрос хода");
                    return;
                }
            } catch (JSONException e) {
                emitBot("error", "", "Некорректный запрос хода");
                return;
            }

            activeBotRequestId = requestId;
            JSONArray positions = new JSONArray();
            JSONObject position = new JSONObject();
            try {
                position.put("ply", 0);
                position.put("fen", fen);
                positions.put(position);
            } catch (JSONException e) {
                emitBot("error", requestId, "Некорректная позиция");
                return;
            }

            botStockfish.analyze(positions, depth, movetime, multipv, skill, new StockfishEngine.Listener() {
                @Override
                public void onProgress(int done, int total, String bestMove, int currentDepth,
                                       int targetDepth, String scoreType, int score) {
                    // The UI only needs the final move; avoid a JS bridge call
                    // every 500 ms while the bot is thinking.
                }

                @Override
                public void onPosition(JSONObject result) {
                    emitBot("position", requestId, result);
                }

                @Override
                public void onDone(boolean cancelled) {
                    try {
                        JSONObject payload = new JSONObject();
                        payload.put("cancelled", cancelled);
                        emitBot("done", requestId, payload);
                    } catch (JSONException ignored) {
                    }
                    if (requestId.equals(activeBotRequestId)) activeBotRequestId = "";
                }

                @Override
                public void onError(String message) {
                    emitBot("error", requestId,
                            message == null ? "Ошибка движка" : message);
                    if (requestId.equals(activeBotRequestId)) activeBotRequestId = "";
                }
            });
        }

        @JavascriptInterface
        public void botSearchCancel(final String requestId) {
            if (botStockfish != null && requestId != null
                    && requestId.equals(activeBotRequestId)) {
                botStockfish.cancel();
            }
        }

        private void emitBot(String event, String requestId, Object payload) {
            try {
                JSONObject message = new JSONObject();
                message.put("event", event);
                message.put("requestId", requestId == null ? "" : requestId);
                message.put("payload", payload == null ? JSONObject.NULL : payload);
                final String js = "(function(){try{if(window.GambitEngine&&GambitEngine.onNativeEvent){"
                        + "GambitEngine.onNativeEvent(" + JSONObject.quote(message.toString()) + ");"
                        + "}}catch(e){}})();";
                runJs(js);
            } catch (JSONException e) {
                Log.w(TAG, "bot event failed", e);
            }
        }

        @JavascriptInterface
        public void analysisShutdown() {
            if (stockfish != null) stockfish.close();
        }

        private void emitReview(String event, String gameId, String requestId, Object payload) {
            try {
                Log.d(TAG, "Review event=" + event + " request=" + requestId);
                JSONObject message = new JSONObject();
                message.put("event", event);
                message.put("gameId", gameId == null ? "" : gameId);
                message.put("requestId", requestId == null ? "" : requestId);
                message.put("payload", payload == null ? JSONObject.NULL : payload);
                final String js = "(function(){try{if(window.ChessyReview&&window.ChessyReview.onNativeEvent){"
                        + "window.ChessyReview.onNativeEvent(" + JSONObject.quote(message.toString()) + ");"
                        + "}}catch(e){}})();";
                runOnUiThread(() -> {
                    if (webView != null) webView.evaluateJavascript(js, null);
                });
            } catch (JSONException e) {
                Log.w(TAG, "review event failed", e);
            }
        }

        @JavascriptInterface
        public void vibrate(final int ms) {
            runOnUiThread(() -> {
                try {
                    Vibrator vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                    if (vibrator == null || !vibrator.hasVibrator()) return;
                    int duration = Math.max(10, ms);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        vibrator.vibrate(duration);
                    }
                } catch (Exception e) {
                    Log.w(TAG, "vibration failed", e);
                }
            });
        }

        @JavascriptInterface
        public void notificationsSync(final String json) {
            if (json == null) return;
            try {
                final JSONObject data = new JSONObject(json);
                runOnUiThread(() -> {
                    GambitNotifications.sync(MainActivity.this, data);
                    if (data.optBoolean("enabled", true)) {
                        requestNotificationPermission(data.optBoolean("requestPermission", false));
                    }
                });
            } catch (JSONException e) {
                Log.w(TAG, "invalid notification payload", e);
            }
        }

        @JavascriptInterface
        public String notificationsStatus() {
            try {
                JSONObject status = new JSONObject();
                status.put("supported", true);
                status.put("enabled", GambitNotifications.isEnabled(MainActivity.this));
                status.put("permission", GambitNotifications.permissionGranted(MainActivity.this));
                status.put("asked", GambitNotifications.wasPermissionAsked(MainActivity.this));
                return status.toString();
            } catch (JSONException e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void notificationsRequestPermission() {
            runOnUiThread(() -> requestNotificationPermission(true));
        }

        @JavascriptInterface
        public void notificationsPreview() {
            runOnUiThread(() -> {
                if (GambitNotifications.preview(MainActivity.this)) {
                    Toast.makeText(MainActivity.this, "Уведомление отправлено", Toast.LENGTH_SHORT).show();
                } else {
                    requestNotificationPermission(true);
                }
            });
        }

        @JavascriptInterface
        public void setSystemBars(final String background, final boolean darkIcons) {
            runOnUiThread(() -> {
                try {
                    int color = Color.parseColor(background);
                    getWindow().setStatusBarColor(color);
                    getWindow().setNavigationBarColor(color);
                    int lightMask = 0;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        lightMask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                        WindowInsetsController controller = getWindow().getInsetsController();
                        if (controller != null) {
                            controller.setSystemBarsAppearance(darkIcons ? lightMask : 0, lightMask);
                        }
                    } else {
                        View decor = getWindow().getDecorView();
                        int flags = decor.getSystemUiVisibility();
                        if (darkIcons) {
                            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                            }
                        } else {
                            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                            }
                        }
                        decor.setSystemUiVisibility(flags);
                    }
                } catch (IllegalArgumentException e) {
                    Log.w(TAG, "bad system bar colour", e);
                }
            });
        }

        @JavascriptInterface
        public void setKeepScreenOn(final boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
    }

    private void requestNotificationPermission(final boolean force) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            GambitNotifications.reschedule(this);
            return;
        }
        if (GambitNotifications.permissionGranted(this)) {
            GambitNotifications.reschedule(this);
            return;
        }
        boolean asked = GambitNotifications.wasPermissionAsked(this);
        if (!force && asked) return;
        if (force && asked
                && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            Toast.makeText(this, "Разрешите уведомления в настройках Android", Toast.LENGTH_LONG).show();
            try {
                Intent settings = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                settings.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                startActivity(settings);
            } catch (Exception e) {
                Log.w(TAG, "notification settings failed", e);
            }
            return;
        }
        GambitNotifications.markPermissionAsked(this);
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},
                NOTIFICATION_PERMISSION_REQUEST);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != NOTIFICATION_PERMISSION_REQUEST) return;
        boolean granted = grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        GambitNotifications.markPermissionAsked(this);
        if (granted) GambitNotifications.reschedule(this);
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){try{if(window.gambitNotificationPermission)window.gambitNotificationPermission("
                            + granted + ");}catch(e){}})();",
                    null);
        }
    }

    private void handleBack() {
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return !!(window.appBack&&window.appBack());}catch(e){return false;}})()",
                value -> {
                    if (!"true".equals(value)) finish();
                });
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        handleBack();
    }

    @Override
    protected void onPause() {
        isVisible = false;
        if (webView != null) {
            // The game clock is paused by the page itself on visibilitychange;
            // this call makes the same transition happen immediately and is
            // idempotent, so both lifecycle paths share one clock policy.
            webView.evaluateJavascript(
                    "(function(){try{if(window.appPause)window.appPause();}catch(e){}})()", null);
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        isVisible = true;
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript(
                    "(function(){try{if(window.appResume)window.appResume();}catch(e){}})()", null);
        }
    }

    @Override
    protected void onDestroy() {
        if (wearSync != null) {
            wearSync.stop();
            wearSync = null;
        }
        if (stockfish != null) {
            stockfish.close();
            stockfish = null;
        }
        if (botStockfish != null) {
            botStockfish.close();
            botStockfish = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("GambitNative");
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
