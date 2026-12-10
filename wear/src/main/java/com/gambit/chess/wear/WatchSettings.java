package com.gambit.chess.wear;

import android.content.Context;
import android.content.SharedPreferences;

import com.github.bhlangonijr.chesslib.Side;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/**
 * Small persisted preference store for the watch app.
 *
 * The watch has no account layer; these are the choices a player expects to
 * survive a reboot: opponent, colour, board theme, piece set and haptics.
 */
final class WatchSettings {
    enum Theme {
        GAMBIT("Gambit",
                0xFF121512, 0xFF1C231C, 0xFF3A4A34,
                0xFFEEEED2, 0xFF769656,
                0xFFF2F5F0, 0xFF9AA39A, 0xFF81B64C, 0xFFF0B93B, 0xFFE85D4A),
        MIDNIGHT("Ночь",
                0xFF0A1017, 0xFF14202B, 0xFF2D465B,
                0xFFD9E4EC, 0xFF547690,
                0xFFF4F9FD, 0xFF93A8BA, 0xFF4EA8DE, 0xFFF2C14E, 0xFFEB6B5B),
        CLASSIC("Классика",
                0xFF1B130C, 0xFF2B1E13, 0xFF5B3F28,
                0xFFF0D9B5, 0xFFB58863,
                0xFFFFF5E8, 0xFFBDA88F, 0xFFD9A441, 0xFFF0C36A, 0xFFE85D4A);

        final String label;
        final int bg;
        final int panel;
        final int edge;
        final int light;
        final int dark;
        final int text;
        final int muted;
        final int accent;
        final int gold;
        final int red;

        Theme(String label, int bg, int panel, int edge, int light, int dark,
              int text, int muted, int accent, int gold, int red) {
            this.label = label;
            this.bg = bg;
            this.panel = panel;
            this.edge = edge;
            this.light = light;
            this.dark = dark;
            this.text = text;
            this.muted = muted;
            this.accent = accent;
            this.gold = gold;
            this.red = red;
        }

        Theme next() {
            Theme[] all = values();
            return all[(ordinal() + 1) % all.length];
        }
    }

    enum PieceStyle {
        NIGHT("Ночь", "night"),
        CLASSIC("Классика", "classic"),
        DAY("День", "day");

        final String label;
        final String assetDir;

        PieceStyle(String label, String assetDir) {
            this.label = label;
            this.assetDir = assetDir;
        }

        PieceStyle next() {
            PieceStyle[] all = values();
            return all[(ordinal() + 1) % all.length];
        }
    }

    private static final String PREFS = "gambit_wear";
    private static final String KEY_THEME = "theme";
    private static final String KEY_PIECES = "pieces";
    private static final String KEY_HINTS = "hints";
    private static final String KEY_HAPTICS = "haptics";
    private static final String KEY_COORDS = "coordinates";
    private static final String KEY_BOT = "bot_id";
    private static final String KEY_PROCESSOR = "processor_rating";
    private static final String KEY_COLOR = "colour";
    private static final String KEY_DIRTY = "sync_dirty";

    private final SharedPreferences prefs;
    private Theme theme;
    private PieceStyle pieceStyle;
    private boolean hints;
    private boolean haptics;
    private boolean coordinates;
    private GameController.Bot bot;
    private GameController.ColorChoice color;
    private int processorRating;
    private Runnable onChanged;
    private boolean applyingRemote;
    private final Set<String> dirty = new HashSet<>();

    WatchSettings(Context context) {
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        theme = pick(Theme.values(), prefs.getInt(KEY_THEME, 0), Theme.GAMBIT);
        pieceStyle = pick(PieceStyle.values(), prefs.getInt(KEY_PIECES, 0), PieceStyle.NIGHT);
        hints = prefs.getBoolean(KEY_HINTS, true);
        haptics = prefs.getBoolean(KEY_HAPTICS, true);
        coordinates = prefs.getBoolean(KEY_COORDS, false);
        Object savedBot = prefs.getAll().get(KEY_BOT);
        bot = savedBot instanceof String
                ? GameController.Bot.byId((String) savedBot)
                : GameController.Bot.SOFIA;
        processorRating = Math.max(600, Math.min(2800,
                (prefs.getInt(KEY_PROCESSOR, 1200) / 100) * 100));
        color = pick(GameController.ColorChoice.values(), prefs.getInt(KEY_COLOR, 0),
                GameController.ColorChoice.WHITE);
        Set<String> savedDirty = prefs.getStringSet(KEY_DIRTY, null);
        if (savedDirty != null) dirty.addAll(savedDirty);
    }

    void setOnChanged(Runnable listener) {
        onChanged = listener;
    }

    void setRemoteApply(boolean value) {
        applyingRemote = value;
    }

    private void markDirty(String key) {
        if (applyingRemote) return;
        dirty.add(key);
        prefs.edit().putStringSet(KEY_DIRTY, new HashSet<>(dirty)).apply();
    }

    private void notifyChanged() {
        if (!applyingRemote && onChanged != null) onChanged.run();
    }

    boolean hasDirty() {
        return !dirty.isEmpty();
    }

    boolean clearDirty() {
        if (dirty.isEmpty()) return false;
        dirty.clear();
        prefs.edit().remove(KEY_DIRTY).apply();
        return true;
    }

    Theme getTheme() {
        return theme;
    }

    PieceStyle getPieceStyle() {
        return pieceStyle;
    }

    boolean hintsEnabled() {
        return hints;
    }

    boolean hapticsEnabled() {
        return haptics;
    }

    boolean coordinatesEnabled() {
        return coordinates;
    }

    GameController.Bot getBot() {
        return bot;
    }

    int getProcessorRating() {
        return processorRating;
    }

    GameController.ColorChoice getColorChoice() {
        return color;
    }

    void setTheme(Theme value) {
        theme = value;
        markDirty("theme");
        prefs.edit().putInt(KEY_THEME, value.ordinal()).apply();
        notifyChanged();
    }

    void setPieceStyle(PieceStyle value) {
        pieceStyle = value;
        markDirty("pieces");
        prefs.edit().putInt(KEY_PIECES, value.ordinal()).apply();
        notifyChanged();
    }

    void setHints(boolean value) {
        hints = value;
        markDirty("showLegal");
        prefs.edit().putBoolean(KEY_HINTS, value).apply();
        notifyChanged();
    }

    void setHaptics(boolean value) {
        haptics = value;
        markDirty("haptics");
        prefs.edit().putBoolean(KEY_HAPTICS, value).apply();
        notifyChanged();
    }

    void setCoordinates(boolean value) {
        coordinates = value;
        markDirty("coords");
        prefs.edit().putBoolean(KEY_COORDS, value).apply();
        notifyChanged();
    }

    void setBot(GameController.Bot value) {
        bot = value;
        markDirty("botId");
        prefs.edit().putString(KEY_BOT, value.id).apply();
        notifyChanged();
    }

    void setProcessorRating(int value) {
        processorRating = Math.max(600, Math.min(2800, (value / 100) * 100));
        markDirty("processorRating");
        prefs.edit().putInt(KEY_PROCESSOR, processorRating).apply();
        notifyChanged();
    }

    void setColorChoice(GameController.ColorChoice value) {
        color = value;
        markDirty("color");
        prefs.edit().putInt(KEY_COLOR, value.ordinal()).apply();
        notifyChanged();
    }

    void resetLook() {
        theme = Theme.GAMBIT;
        pieceStyle = PieceStyle.NIGHT;
        hints = true;
        haptics = true;
        coordinates = false;
        dirty.add("theme");
        dirty.add("pieces");
        dirty.add("showLegal");
        dirty.add("haptics");
        dirty.add("coords");
        prefs.edit()
                .putInt(KEY_THEME, theme.ordinal())
                .putInt(KEY_PIECES, pieceStyle.ordinal())
                .putBoolean(KEY_HINTS, hints)
                .putBoolean(KEY_HAPTICS, haptics)
                .putBoolean(KEY_COORDS, coordinates)
                .putStringSet(KEY_DIRTY, new HashSet<>(dirty))
                .apply();
        notifyChanged();
    }

    JSONObject toJson() {
        JSONObject out = new JSONObject();
        try {
            out.put("botId", bot.id);
            out.put("processorRating", processorRating);
            out.put("color", color.side == Side.WHITE ? "w" : "b");
            out.put("haptics", haptics);
            out.put("coords", coordinates);
            out.put("showLegal", hints);
            out.put("appTheme", theme.name());
            out.put("pieceSet", pieceStyle.assetDir);
            JSONArray list = new JSONArray();
            for (String key : dirty) list.put(key);
            out.put("dirty", list);
        } catch (Exception ignored) {
        }
        return out;
    }

    boolean applyFromPhone(JSONObject state) {
        if (state == null) return false;
        boolean previous = applyingRemote;
        applyingRemote = true;
        boolean changed = false;
        try {
            JSONObject prefsJson = state.optJSONObject("prefs");
            if (prefsJson != null) {
                if (!dirty.contains("botId")) {
                    GameController.Bot nextBot = GameController.Bot.byId(
                            prefsJson.optString("botId", bot.id));
                    if (nextBot != bot) {
                        bot = nextBot;
                        changed = true;
                    }
                }
                if (!dirty.contains("processorRating")) {
                    int nextProcessor = prefsJson.optInt("processorRating", processorRating);
                    nextProcessor = Math.max(600, Math.min(2800, (nextProcessor / 100) * 100));
                    if (nextProcessor != processorRating) {
                        processorRating = nextProcessor;
                        changed = true;
                    }
                }
                if (!dirty.contains("color")) {
                    String nextColor = prefsJson.optString("color", "");
                    if ("w".equals(nextColor) && color != GameController.ColorChoice.WHITE) {
                        color = GameController.ColorChoice.WHITE;
                        changed = true;
                    } else if ("b".equals(nextColor) && color != GameController.ColorChoice.BLACK) {
                        color = GameController.ColorChoice.BLACK;
                        changed = true;
                    }
                }
            }
            JSONObject settingsJson = state.optJSONObject("settings");
            if (settingsJson != null) {
                if (!dirty.contains("haptics")) {
                    boolean nextHaptics = settingsJson.optBoolean("haptics", haptics);
                    if (nextHaptics != haptics) { haptics = nextHaptics; changed = true; }
                }
                if (!dirty.contains("coords")) {
                    boolean nextCoords = settingsJson.optBoolean("coords", coordinates);
                    if (nextCoords != coordinates) { coordinates = nextCoords; changed = true; }
                }
                if (!dirty.contains("showLegal")) {
                    boolean nextHints = settingsJson.optBoolean("showLegal", hints);
                    if (nextHints != hints) { hints = nextHints; changed = true; }
                }
                if (!dirty.contains("theme")) {
                    String appTheme = settingsJson.optString("appTheme", "");
                    Theme nextTheme = "dark".equals(appTheme) ? Theme.MIDNIGHT
                            : "light".equals(appTheme) ? Theme.CLASSIC : Theme.GAMBIT;
                    if (!appTheme.isEmpty() && nextTheme != theme) {
                        theme = nextTheme;
                        changed = true;
                    }
                }
                if (!dirty.contains("pieces")) {
                    String nextPieces = settingsJson.optString("pieceSet", "");
                    if ("classic".equals(nextPieces) && pieceStyle != PieceStyle.CLASSIC) {
                        pieceStyle = PieceStyle.CLASSIC;
                        changed = true;
                    } else if ("minimal".equals(nextPieces) && pieceStyle != PieceStyle.NIGHT) {
                        pieceStyle = PieceStyle.NIGHT;
                        changed = true;
                    }
                }
            }
            if (changed) persistAll();
        } finally {
            applyingRemote = previous;
        }
        if (changed && !previous) notifyChanged();
        return changed;
    }

    private void persistAll() {
        prefs.edit()
                .putInt(KEY_THEME, theme.ordinal())
                .putInt(KEY_PIECES, pieceStyle.ordinal())
                .putBoolean(KEY_HINTS, hints)
                .putBoolean(KEY_HAPTICS, haptics)
                .putBoolean(KEY_COORDS, coordinates)
                .putString(KEY_BOT, bot.id)
                .putInt(KEY_PROCESSOR, processorRating)
                .putInt(KEY_COLOR, color.ordinal())
                .putStringSet(KEY_DIRTY, new HashSet<>(dirty))
                .apply();
    }

    private static <T> T pick(T[] values, int index, T fallback) {
        if (index < 0 || index >= values.length) return fallback;
        return values[index];
    }
}
