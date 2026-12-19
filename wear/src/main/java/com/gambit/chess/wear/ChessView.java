package com.gambit.chess.wear;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;

import com.github.bhlangonijr.chesslib.Board;
import com.github.bhlangonijr.chesslib.Piece;
import com.github.bhlangonijr.chesslib.PieceType;
import com.github.bhlangonijr.chesslib.Side;
import com.github.bhlangonijr.chesslib.Square;
import com.github.bhlangonijr.chesslib.move.Move;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Native watch UI: a small, watch-first app shell around the board.
 *
 * Screens are canvas-drawn so the same layout fits 454 and 498 px round
 * displays without XML inflation or a separate phone-style activity stack.
 * The board stays the focus once a game starts; bots and appearance live in
 * proper screens instead of a single long action menu.
 */
final class ChessView extends View {
    private enum Screen {
        HOME, BOTS, SETTINGS, GAME
    }

    private static final int COLOR_AMBIENT_LIGHT = 0xFF252B24;
    private static final int COLOR_AMBIENT_DARK = 0xFF121512;
    private static final int COLOR_AMBIENT_TEXT = 0xFFB8C1B4;
    private static final int COLOR_DIM = 0xD9000000;
    private static final int COLOR_BUTTON_TEXT = 0xFF102008;

    private static final class Hit {
        final RectF rect;
        final Runnable action;

        Hit(RectF rect, Runnable action) {
            this.rect = rect;
            this.action = action;
        }
    }

    private final GameController game;
    private final WatchSettings settings;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Map<Integer, Bitmap> pieceBitmaps = new HashMap<>();
    private final Map<Integer, Bitmap> avatarBitmaps = new HashMap<>();

    private final List<Hit> homeHits = new ArrayList<>();
    private final List<Hit> botHits = new ArrayList<>();
    private final List<Hit> settingsHits = new ArrayList<>();
    private final List<Hit> gameHits = new ArrayList<>();
    private final List<Hit> menuHits = new ArrayList<>();
    private final List<Hit> promotionHits = new ArrayList<>();
    private final List<Hit> resultHits = new ArrayList<>();

    private float width;
    private float height;
    private float unit;
    private float boardSize;
    private float boardLeft;
    private float boardTop;

    private Screen screen = Screen.HOME;
    private Screen returnScreen = Screen.HOME;
    private float botsScroll;
    private float botsMaxScroll;
    private float botsDownY;
    private float botsDownScroll;
    private boolean botsDragging;
    private RectF engineSliderTrack;
    private RectF engineSliderHit;
    private boolean engineSliderDragging;
    private boolean gameStarted;
    private boolean ambient;
    private boolean menuOpen;
    private boolean promotionOpen;
    private boolean resultDismissed;
    private Square promotionFrom;
    private Square promotionTo;
    private int lastPly;
    private String syncLabel = "нет связи";
    private boolean syncConnected;
    private Runnable syncAction;

    private int cBg;
    private int cPanel;
    private int cEdge;
    private int cLight;
    private int cDark;
    private int cText;
    private int cMuted;
    private int cAccent;
    private int cGold;
    private int cRed;
    private int cLast;
    private int cSelected;
    private int cCheck;

    ChessView(Context context, GameController game, WatchSettings settings) {
        super(context);
        this.game = game;
        this.settings = settings;
        setFocusable(true);
        setFocusableInTouchMode(true);
        setClickable(true);
        setKeepScreenOn(false);
        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        text.setTextAlign(Paint.Align.CENTER);
        applyTheme();
        loadPieceBitmaps();
        loadAvatarBitmaps();
    }

    private void applyTheme() {
        WatchSettings.Theme theme = settings.getTheme();
        cBg = theme.bg;
        cPanel = theme.panel;
        cEdge = theme.edge;
        cLight = theme.light;
        cDark = theme.dark;
        cText = theme.text;
        cMuted = theme.muted;
        cAccent = theme.accent;
        cGold = theme.gold;
        cRed = theme.red;
        cLast = withAlpha(cGold, 0x66);
        cSelected = withAlpha(cAccent, 0x66);
        cCheck = withAlpha(cRed, 0x99);
    }

    private void loadAvatarBitmaps() {
        avatarBitmaps.clear();
        for (int i = 0; i < 16; i++) {
            String name = "human" + String.format(Locale.US, "%02d", i + 1) + ".png";
            loadAvatarBitmap(i, name);
        }
        loadAvatarBitmap(16, "mittens.png");
        loadAvatarBitmap(17, "mittens-red.png");
    }

    private void loadAvatarBitmap(int key, String name) {
        try (InputStream input = getContext().getAssets().open("avatars/" + name)) {
            Bitmap bitmap = BitmapFactory.decodeStream(input);
            if (bitmap != null) avatarBitmaps.put(key, bitmap);
        } catch (Exception ignored) {
            // Missing portrait falls back to the player's initial.
        }
    }

    private void loadPieceBitmaps() {
        pieceBitmaps.clear();
        String folder = settings.getPieceStyle().assetDir;
        for (Piece piece : Piece.values()) {
            if (piece == Piece.NONE) continue;
            String symbol = piece.getFenSymbol();
            if (symbol == null || symbol.isEmpty()) continue;
            String name = (Character.isUpperCase(symbol.charAt(0)) ? "w" : "b")
                    + symbol.toLowerCase(Locale.US) + ".png";
            try (InputStream input = getContext().getAssets().open("pieces/" + folder + "/" + name)) {
                Bitmap bitmap = BitmapFactory.decodeStream(input);
                if (bitmap != null) pieceBitmaps.put(piece.ordinal(), bitmap);
            } catch (Exception ignored) {
                // A missing bitmap falls back to a drawn piece token.
            }
        }
    }

    void setAmbient(boolean ambient) {
        this.ambient = ambient;
        if (ambient) {
            menuOpen = false;
            promotionOpen = false;
        }
        invalidate();
    }

    void onGameChanged() {
        int ply = game.getPlyCount();
        if (ply > lastPly && gameStarted) {
            boolean check = game.getBoard().isKingAttacked();
            performHaptic(check
                    ? HapticFeedbackConstants.LONG_PRESS
                    : HapticFeedbackConstants.VIRTUAL_KEY);
        }
        lastPly = ply;
        if (!game.isGameOver()) resultDismissed = false;
        invalidate();
    }

    void setSyncAction(Runnable action) {
        syncAction = action;
    }

    void setSyncStatus(String label, boolean connected) {
        if (label == null || label.isEmpty()) return;
        syncLabel = label;
        syncConnected = connected;
        invalidate();
    }

    void onRemoteState() {
        boolean active = game.hasMoves() && !game.isGameOver();
        gameStarted = active;
        lastPly = game.getPlyCount();
        applyTheme();
        loadPieceBitmaps();
        loadAvatarBitmaps();
        invalidate();
    }

    boolean handleBack() {
        if (menuOpen) {
            menuOpen = false;
            invalidate();
            return true;
        }
        if (promotionOpen) {
            promotionOpen = false;
            promotionFrom = null;
            promotionTo = null;
            invalidate();
            return true;
        }
        if (screen == Screen.GAME && game.isGameOver() && !resultDismissed) {
            resultDismissed = true;
            invalidate();
            return true;
        }
        if (screen == Screen.GAME && game.getSelected() != null) {
            game.clearSelection();
            return true;
        }
        if (screen == Screen.BOTS || screen == Screen.SETTINGS) {
            screen = returnScreen;
            invalidate();
            return true;
        }
        if (screen == Screen.GAME) {
            screen = Screen.HOME;
            game.clearSelection();
            invalidate();
            return true;
        }
        return false;
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        width = w;
        height = h;
        unit = Math.min(width, height);
        // 0.66 keeps the four board corners comfortably inside the round
        // 498px display, including the bottom corners near the bezel.
        boardSize = unit * 0.66f;
        boardLeft = (width - boardSize) / 2f;
        boardTop = (height - boardSize) / 2f + height * 0.02f;
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (width <= 0 || height <= 0 || unit <= 0) return;

        canvas.drawColor(cBg);
        clearHits();

        if (ambient) {
            drawAmbient(canvas);
            return;
        }

        switch (screen) {
            case HOME:
                drawHome(canvas);
                break;
            case BOTS:
                drawBots(canvas);
                break;
            case SETTINGS:
                drawSettings(canvas);
                break;
            case GAME:
            default:
                drawGame(canvas);
                break;
        }

        if (screen == Screen.GAME && game.isBotThinking()) {
            postInvalidateDelayed(120);
        }
    }

    private void clearHits() {
        homeHits.clear();
        botHits.clear();
        settingsHits.clear();
        gameHits.clear();
        menuHits.clear();
        promotionHits.clear();
        resultHits.clear();
    }

    private void drawAmbient(Canvas canvas) {
        canvas.drawColor(0xFF000000);
        if (screen == Screen.GAME) {
            drawBoard(canvas);
            text.setTextSize(Math.max(13f, unit * 0.031f));
            text.setColor(COLOR_AMBIENT_TEXT);
            canvas.drawText(game.getStatusText(), width / 2f,
                    Math.max(25f, boardTop * 0.45f), text);
        } else {
            text.setTextSize(Math.max(22f, unit * 0.062f));
            text.setColor(COLOR_AMBIENT_TEXT);
            canvas.drawText("Gambit", width / 2f, height * 0.47f, text);
            text.setTextSize(Math.max(11f, unit * 0.026f));
            text.setColor(0xFF788177);
            canvas.drawText("шахматы на часах", width / 2f, height * 0.56f, text);
        }
    }

    // ---------------------------------------------------------------- home

    private void drawHome(Canvas canvas) {
        float left = width * 0.08f;
        float right = width - left;

        drawHomeLogo(canvas);
        drawBotCard(canvas, left, right, unit * 0.30f, unit * 0.19f);

        boolean active = gameStarted && !game.isGameOver();
        text.setTextSize(Math.max(10f, unit * 0.023f));
        text.setColor(cMuted);
        if (active) {
            canvas.drawText("Партия: " + game.getColorChoice().label,
                    width / 2f, unit * 0.535f, text);
        } else {
            drawColorPills(canvas, unit * 0.515f, unit * 0.072f);
        }
        drawPrimaryButton(canvas, active ? "Продолжить" : "Играть",
                unit * 0.625f, unit * 0.115f, () -> {
                    if (active) {
                        screen = Screen.GAME;
                    } else {
                        startNewGame();
                    }
                    invalidate();
                });

        drawSecondaryButtons(canvas, unit * 0.765f, unit * 0.105f);

        text.setTextSize(Math.max(11f, unit * 0.025f));
        text.setColor(cMuted);
        if (active) {
            float y = unit * 0.915f;
            text.setColor(cAccent);
            canvas.drawText("Новая партия", width / 2f, y, text);
            RectF hit = new RectF(width / 2f - unit * 0.17f, y - unit * 0.035f,
                    width / 2f + unit * 0.17f, y + unit * 0.025f);
            homeHits.add(new Hit(hit, this::startNewGame));
        } else {
            canvas.drawText("Gambit Chess · Wear OS", width / 2f, unit * 0.935f, text);
        }
    }

    private void drawHomeLogo(Canvas canvas) {
        float cx = width / 2f;
        float cy = unit * 0.10f;
        float radius = unit * 0.047f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(withAlpha(cAccent, 0x22));
        canvas.drawCircle(cx, cy, radius, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(2f);
        paint.setColor(cAccent);
        canvas.drawCircle(cx, cy, radius, paint);

        Bitmap knight = pieceBitmaps.get(Piece.WHITE_KNIGHT.ordinal());
        if (knight != null) {
            float size = radius * 1.25f;
            RectF dst = new RectF(cx - size / 2f, cy - size / 2f,
                    cx + size / 2f, cy + size / 2f);
            canvas.drawBitmap(knight, null, dst, paint);
        }

        text.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        text.setTextSize(Math.max(26f, unit * 0.062f));
        text.setColor(cText);
        canvas.drawText("Gambit", cx, unit * 0.205f, text);
        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        text.setTextSize(Math.max(10f, unit * 0.023f));
        text.setColor(cMuted);
        canvas.drawText("шахматы на часах", cx, unit * 0.247f, text);
    }

    private void drawBotCard(Canvas canvas, float left, float right, float top, float h) {
        RectF card = new RectF(left, top, right, top + h);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cPanel);
        canvas.drawRoundRect(card, unit * 0.045f, unit * 0.045f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.5f);
        paint.setColor(cEdge);
        canvas.drawRoundRect(card, unit * 0.045f, unit * 0.045f, paint);

        GameController.Bot bot = game.getBot();
        float avatarCx = left + unit * 0.075f;
        float avatarCy = card.centerY();
        float avatarR = unit * 0.052f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(withAlpha(cAccent, 0x20));
        canvas.drawCircle(avatarCx, avatarCy, avatarR, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.5f);
        paint.setColor(withAlpha(cAccent, 0xAA));
        canvas.drawCircle(avatarCx, avatarCy, avatarR, paint);
        drawBotAvatar(canvas, bot, avatarCx, avatarCy, avatarR * 1.18f);

        float textLeft = left + unit * 0.145f;
        text.setTextAlign(Paint.Align.LEFT);
        text.setTextSize(Math.max(15f, unit * 0.037f));
        text.setColor(cText);
        canvas.drawText(bot.name, textLeft, card.centerY() - unit * 0.008f, text);
        text.setTextSize(Math.max(10f, unit * 0.023f));
        text.setColor(cMuted);
        canvas.drawText(game.getBotSubtitle(), textLeft, card.centerY() + unit * 0.033f, text);
        text.setTextAlign(Paint.Align.CENTER);

        float chipRight = right - unit * 0.022f;
        float chipLeft = chipRight - unit * 0.17f;
        float chipTop = card.centerY() - unit * 0.036f;
        RectF chip = new RectF(chipLeft, chipTop, chipRight, chipTop + unit * 0.072f);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cBg);
        canvas.drawRoundRect(chip, chip.height() / 2f, chip.height() / 2f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1f);
        paint.setColor(cEdge);
        canvas.drawRoundRect(chip, chip.height() / 2f, chip.height() / 2f, paint);
        text.setTextSize(Math.max(9f, unit * 0.021f));
        text.setColor(cAccent);
        canvas.drawText("Сменить", chip.centerX(),
                chip.centerY() + text.getTextSize() * 0.34f, text);
        homeHits.add(new Hit(card, () -> openBots(Screen.HOME)));
    }

    private void drawColorPills(Canvas canvas, float top, float h) {
        float gap = unit * 0.016f;
        float pillW = unit * 0.225f;
        float total = pillW * 2f + gap;
        float left = width / 2f - total / 2f;
        GameController.ColorChoice[] choices = GameController.ColorChoice.values();
        for (int i = 0; i < choices.length; i++) {
            GameController.ColorChoice choice = choices[i];
            RectF pill = new RectF(left + i * (pillW + gap), top,
                    left + i * (pillW + gap) + pillW, top + h);
            boolean active = game.getColorChoice() == choice;
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(active ? cAccent : cPanel);
            canvas.drawRoundRect(pill, h / 2f, h / 2f, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1.2f);
            paint.setColor(active ? cAccent : cEdge);
            canvas.drawRoundRect(pill, h / 2f, h / 2f, paint);
            text.setTextSize(Math.max(11f, unit * 0.025f));
            text.setColor(active ? COLOR_BUTTON_TEXT : cText);
            canvas.drawText(choice.label, pill.centerX(),
                    pill.centerY() + text.getTextSize() * 0.34f, text);
            homeHits.add(new Hit(pill, () -> {
                game.setColorChoice(choice);
                invalidate();
            }));
        }
    }

    private void drawPrimaryButton(Canvas canvas, String label, float top, float h, Runnable action) {
        float buttonW = width * 0.58f;
        RectF button = new RectF(width / 2f - buttonW / 2f, top,
                width / 2f + buttonW / 2f, top + h);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cAccent);
        canvas.drawRoundRect(button, h / 2f, h / 2f, paint);

        float iconX = button.left + h * 0.45f;
        float iconY = button.centerY();
        Path play = new Path();
        play.moveTo(iconX, iconY - h * 0.14f);
        play.lineTo(iconX + h * 0.20f, iconY);
        play.lineTo(iconX, iconY + h * 0.14f);
        play.close();
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(COLOR_BUTTON_TEXT);
        canvas.drawPath(play, paint);

        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        text.setTextSize(Math.max(17f, unit * 0.042f));
        text.setColor(COLOR_BUTTON_TEXT);
        canvas.drawText(label, button.centerX() + h * 0.10f,
                button.centerY() + text.getTextSize() * 0.34f, text);
        homeHits.add(new Hit(button, action));
    }

    private void drawSecondaryButtons(Canvas canvas, float top, float h) {
        float gap = unit * 0.020f;
        float buttonW = unit * 0.315f;
        float left = width / 2f - (buttonW * 2f + gap) / 2f;
        drawSecondaryButton(canvas, new RectF(left, top, left + buttonW, top + h),
                "Боты", true, () -> openBots(Screen.HOME));
        drawSecondaryButton(canvas, new RectF(left + buttonW + gap, top,
                        left + buttonW * 2f + gap, top + h),
                "Настройки", false, () -> openSettings(Screen.HOME));
    }

    private void drawSecondaryButton(Canvas canvas, RectF rect, String label,
                                     boolean botsIcon, Runnable action) {
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cPanel);
        canvas.drawRoundRect(rect, rect.height() * 0.32f, rect.height() * 0.32f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.2f);
        paint.setColor(cEdge);
        canvas.drawRoundRect(rect, rect.height() * 0.32f, rect.height() * 0.32f, paint);

        float iconCx = rect.left + rect.width() * 0.22f;
        float iconCy = rect.centerY();
        if (botsIcon) {
            Bitmap knight = pieceBitmaps.get(Piece.WHITE_KNIGHT.ordinal());
            if (knight != null) {
                float size = rect.height() * 0.52f;
                RectF dst = new RectF(iconCx - size / 2f, iconCy - size / 2f,
                        iconCx + size / 2f, iconCy + size / 2f);
                canvas.drawBitmap(knight, null, dst, paint);
            }
        } else {
            drawSlidersIcon(canvas, iconCx, iconCy, rect.height() * 0.42f);
        }

        text.setTextAlign(Paint.Align.LEFT);
        text.setTextSize(Math.max(11f, unit * 0.026f));
        text.setColor(cText);
        canvas.drawText(label, rect.left + rect.width() * 0.40f,
                rect.centerY() + text.getTextSize() * 0.34f, text);
        text.setTextAlign(Paint.Align.CENTER);
        homeHits.add(new Hit(rect, action));
    }

    private void drawSlidersIcon(Canvas canvas, float cx, float cy, float size) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(1.5f, size * 0.09f));
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(cAccent);
        float left = cx - size / 2f;
        float right = cx + size / 2f;
        for (int i = 0; i < 3; i++) {
            float y = cy + (i - 1) * size * 0.29f;
            canvas.drawLine(left, y, right, y, paint);
            float knob = left + size * (i == 0 ? 0.66f : i == 1 ? 0.32f : 0.52f);
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(cAccent);
            canvas.drawCircle(knob, y, size * 0.085f, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setColor(cAccent);
        }
        paint.setStrokeCap(Paint.Cap.BUTT);
    }

    // ---------------------------------------------------------------- bots

    private void drawScreenHeader(Canvas canvas, String title, String subtitle) {
        List<Hit> hits = screen == Screen.BOTS ? botHits : settingsHits;
        float y = unit * 0.11f;
        float chevronX = width * 0.25f;
        RectF back = new RectF(chevronX - unit * 0.045f, y - unit * 0.045f,
                chevronX + unit * 0.045f, y + unit * 0.045f);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(1.8f, unit * 0.0045f));
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(cText);
        canvas.drawLine(chevronX + unit * 0.012f, y - unit * 0.018f,
                chevronX - unit * 0.008f, y, paint);
        canvas.drawLine(chevronX - unit * 0.008f, y,
                chevronX + unit * 0.012f, y + unit * 0.018f, paint);
        paint.setStrokeCap(Paint.Cap.BUTT);
        hits.add(new Hit(back, () -> {
            screen = returnScreen;
            invalidate();
        }));

        text.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        text.setTextSize(Math.max(20f, unit * 0.050f));
        text.setColor(cText);
        canvas.drawText(title, width / 2f, y + text.getTextSize() * 0.34f, text);
        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        text.setTextSize(Math.max(10f, unit * 0.022f));
        text.setColor(cMuted);
        canvas.drawText(subtitle, width / 2f, unit * 0.165f, text);
    }

    private void drawBots(Canvas canvas) {
        drawScreenHeader(canvas, "Боты", "Выбери соперника");
        drawBotList(canvas);
        drawDoneButton(canvas, "Готово", () -> {
            screen = returnScreen;
            invalidate();
        }, botHits);
    }

    private void drawBotList(Canvas canvas) {
        float left = width * 0.115f;
        float right = width * 0.885f;
        float viewportTop = unit * 0.205f;
        float viewportBottom = unit * 0.750f;
        float viewportH = viewportBottom - viewportTop;
        float gap = unit * 0.010f;
        float engineH = unit * 0.170f;
        float rowH = unit * 0.108f;
        int rows = 0;
        for (GameController.Bot bot : GameController.Bot.values()) {
            if (!bot.isProcessor()) rows++;
        }
        float total = engineH + gap;
        if (rows > 0) total += rows * rowH + (rows - 1) * gap;
        botsMaxScroll = Math.max(0f, total - viewportH);
        botsScroll = Math.max(0f, Math.min(botsMaxScroll, botsScroll));
        engineSliderTrack = null;
        engineSliderHit = null;

        canvas.save();
        canvas.clipRect(left, viewportTop, right, viewportBottom);
        float y = viewportTop - botsScroll;
        drawEngineRow(canvas, left, right, y, engineH, viewportTop, viewportBottom);
        y += engineH + gap;
        drawBotRow(canvas, GameController.Bot.MITTENS, left, right, y, rowH, viewportTop, viewportBottom);
        y += rowH + gap;
        for (GameController.Bot bot : GameController.Bot.values()) {
            if (bot.isProcessor() || bot.isMittens()) continue;
            drawBotRow(canvas, bot, left, right, y, rowH, viewportTop, viewportBottom);
            y += rowH + gap;
        }
        canvas.restore();

        if (botsMaxScroll > 0f) {
            float trackW = Math.max(2f, unit * 0.007f);
            float trackX = right + unit * 0.018f;
            float thumbH = Math.max(unit * 0.055f, viewportH * viewportH / total);
            float thumbTop = viewportTop + (viewportH - thumbH) * (botsScroll / botsMaxScroll);
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(withAlpha(cMuted, 0x45));
            canvas.drawRoundRect(new RectF(trackX - trackW / 2f, viewportTop,
                    trackX + trackW / 2f, viewportBottom), trackW / 2f, trackW / 2f, paint);
            paint.setColor(withAlpha(cAccent, 0xB0));
            canvas.drawRoundRect(new RectF(trackX - trackW / 2f, thumbTop,
                    trackX + trackW / 2f, thumbTop + thumbH), trackW / 2f, trackW / 2f, paint);
        }
    }

    private void drawEngineRow(Canvas canvas, float left, float right, float top,
                               float h, float viewportTop, float viewportBottom) {
        GameController.Bot processor = GameController.Bot.PROCESSOR;
        boolean selected = game.getBot() == processor;
        RectF row = new RectF(left, top, right, top + h);
        drawBotRowBackground(canvas, row, selected);

        float avatarCx = left + unit * 0.055f;
        float avatarCy = top + h * 0.46f;
        float avatarSize = unit * 0.075f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(withAlpha(cAccent, selected ? 0x30 : 0x16));
        canvas.drawCircle(avatarCx, avatarCy, avatarSize * 0.56f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1f);
        paint.setColor(withAlpha(cAccent, selected ? 0xCC : 0x66));
        canvas.drawCircle(avatarCx, avatarCy, avatarSize * 0.56f, paint);
        drawBotAvatar(canvas, processor, avatarCx, avatarCy, avatarSize);

        text.setTextAlign(Paint.Align.LEFT);
        text.setTextSize(Math.max(14f, unit * 0.030f));
        text.setColor(cText);
        canvas.drawText(processor.name, left + unit * 0.105f,
                top + unit * 0.046f, text);
        text.setTextSize(Math.max(9f, unit * 0.019f));
        text.setColor(cMuted);
        canvas.drawText("Сложность", left + unit * 0.105f,
                top + unit * 0.088f, text);
        text.setTextAlign(Paint.Align.RIGHT);
        text.setColor(cAccent);
        canvas.drawText(String.valueOf(game.getProcessorRating()),
                right - unit * 0.030f, top + unit * 0.088f, text);

        RectF track = new RectF(left + unit * 0.105f, top + unit * 0.116f,
                right - unit * 0.030f, top + unit * 0.128f);
        float t = (game.getProcessorRating() - 600f) / 2200f;
        t = Math.max(0f, Math.min(1f, t));
        float thumbX = track.left + track.width() * t;
        float thumbR = unit * 0.019f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(withAlpha(cEdge, 0xAA));
        canvas.drawRoundRect(track, track.height() / 2f, track.height() / 2f, paint);
        paint.setColor(cAccent);
        canvas.drawRoundRect(new RectF(track.left, track.top, thumbX,
                track.bottom), track.height() / 2f, track.height() / 2f, paint);
        paint.setColor(cBg);
        canvas.drawCircle(thumbX, track.centerY(), thumbR + unit * 0.004f, paint);
        paint.setColor(cAccent);
        canvas.drawCircle(thumbX, track.centerY(), thumbR, paint);

        text.setTextSize(Math.max(8f, unit * 0.016f));
        text.setColor(cMuted);
        text.setTextAlign(Paint.Align.LEFT);
        canvas.drawText("600", track.left, top + unit * 0.153f, text);
        text.setTextAlign(Paint.Align.RIGHT);
        canvas.drawText("2800", track.right, top + unit * 0.153f, text);
        text.setTextAlign(Paint.Align.CENTER);

        engineSliderTrack = track;
        float hitTop = Math.max(track.centerY() - unit * 0.036f, viewportTop);
        float hitBottom = Math.min(track.centerY() + unit * 0.036f, viewportBottom);
        if (hitBottom > hitTop) {
            engineSliderHit = new RectF(track.left - unit * 0.025f, hitTop,
                    track.right + unit * 0.025f, hitBottom);
        }
        addClippedHit(row, viewportTop, viewportBottom, () -> {
            game.setBot(processor);
            tapHaptic();
            invalidate();
        });
    }

    private void drawBotRow(Canvas canvas, GameController.Bot bot, float left, float right,
                            float top, float h, float viewportTop, float viewportBottom) {
        boolean selected = game.getBot() == bot;
        float cy = top + h / 2f;
        RectF row = new RectF(left, top, right, top + h);
        drawBotRowBackground(canvas, row, selected);

        float avatarCx = left + unit * 0.055f;
        float avatarSize = unit * 0.070f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(withAlpha(cAccent, selected ? 0x30 : 0x16));
        canvas.drawCircle(avatarCx, cy, avatarSize * 0.56f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1f);
        paint.setColor(withAlpha(cAccent, selected ? 0xCC : 0x66));
        canvas.drawCircle(avatarCx, cy, avatarSize * 0.56f, paint);
        drawBotAvatar(canvas, bot, avatarCx, cy, avatarSize);

        text.setTextAlign(Paint.Align.LEFT);
        text.setTextSize(Math.max(12f, unit * 0.028f));
        text.setColor(cText);
        canvas.drawText(bot.name, left + unit * 0.105f, cy - unit * 0.006f, text);
        text.setTextSize(Math.max(9f, unit * 0.020f));
        text.setColor(cMuted);
        canvas.drawText(bot.isMittens() ? "300→2800" : String.valueOf(bot.rating), left + unit * 0.105f,
                cy + unit * 0.029f, text);
        text.setTextAlign(Paint.Align.CENTER);

        if (selected) {
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(cAccent);
            canvas.drawCircle(right - unit * 0.028f, top + h / 2f,
                    unit * 0.012f, paint);
        }
        addClippedHit(row, viewportTop, viewportBottom, () -> {
            game.setBot(bot);
            tapHaptic();
            invalidate();
        });
    }

    private void drawBotRowBackground(Canvas canvas, RectF row, boolean selected) {
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(selected ? withAlpha(cAccent, 0x1E) : cPanel);
        canvas.drawRoundRect(row, unit * 0.028f, unit * 0.028f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(selected ? 1.8f : 1.1f);
        paint.setColor(selected ? cAccent : cEdge);
        canvas.drawRoundRect(row, unit * 0.028f, unit * 0.028f, paint);
    }

    private void addClippedHit(RectF rect, float top, float bottom, Runnable action) {
        float hitTop = Math.max(rect.top, top);
        float hitBottom = Math.min(rect.bottom, bottom);
        if (hitBottom <= hitTop) return;
        botHits.add(new Hit(new RectF(rect.left, hitTop, rect.right, hitBottom), action));
    }

    private void setEngineSliderFromX(float x) {
        if (engineSliderTrack == null || engineSliderTrack.width() <= 0f) return;
        float t = (x - engineSliderTrack.left) / engineSliderTrack.width();
        t = Math.max(0f, Math.min(1f, t));
        int rating = 600 + Math.round(t * 22f) * 100;
        if (game.getBot() != GameController.Bot.PROCESSOR) {
            game.setBot(GameController.Bot.PROCESSOR);
        }
        if (game.getProcessorRating() != rating) {
            game.setProcessorRating(rating);
            tapHaptic();
        }
        invalidate();
    }

    private void drawBotAvatar(Canvas canvas, GameController.Bot bot,
                               float cx, float cy, float size) {
        if (bot.isProcessor()) {
            drawEngineAvatar(canvas, cx, cy, size * 0.78f);
            return;
        }
        int avatarKey = bot.isMittens() && game.isMittensPatricia() ? 17 : bot.avatar;
        Bitmap bitmap = avatarBitmaps.get(avatarKey);
        float half = size / 2f;
        RectF dst = new RectF(cx - half, cy - half, cx + half, cy + half);
        if (bitmap != null) {
            canvas.save();
            Path clip = new Path();
            clip.addCircle(cx, cy, half, Path.Direction.CW);
            canvas.clipPath(clip);
            int side = Math.min(bitmap.getWidth(), bitmap.getHeight());
            int sx = (bitmap.getWidth() - side) / 2;
            int sy = (bitmap.getHeight() - side) / 2;
            canvas.drawBitmap(bitmap, new Rect(sx, sy, sx + side, sy + side), dst, paint);
            canvas.restore();
            return;
        }
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(withAlpha(cAccent, 0x30));
        canvas.drawCircle(cx, cy, half, paint);
        text.setTextSize(size * 0.38f);
        text.setColor(cText);
        String initial = bot.name.isEmpty() ? "?" : bot.name.substring(0, 1);
        canvas.drawText(initial, cx, cy + text.getTextSize() * 0.34f, text);
    }

    private void drawEngineAvatar(Canvas canvas, float cx, float cy, float size) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(1.5f, size * 0.10f));
        paint.setColor(cAccent);
        float half = size / 2f;
        canvas.drawCircle(cx, cy, half * 0.48f, paint);
        for (int i = 0; i < 8; i++) {
            double a = Math.PI * 2 * i / 8;
            float x1 = cx + (float) Math.cos(a) * half * 0.62f;
            float y1 = cy + (float) Math.sin(a) * half * 0.62f;
            float x2 = cx + (float) Math.cos(a) * half * 0.92f;
            float y2 = cy + (float) Math.sin(a) * half * 0.92f;
            canvas.drawLine(x1, y1, x2, y2, paint);
        }
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cAccent);
        canvas.drawCircle(cx, cy, half * 0.18f, paint);
        paint.setStyle(Paint.Style.FILL);
    }

    // ------------------------------------------------------------ settings

    private void drawSettings(Canvas canvas) {
        drawScreenHeader(canvas, "Настройки", "Вид и управление");

        float left = width * 0.10f;
        float right = width - left;
        float top = unit * 0.180f;
        float h = unit * 0.088f;
        float gap = unit * 0.008f;

        drawSettingRow(canvas, left, right, top, h, "Тема",
                settings.getTheme().label, () -> {
                    settings.setTheme(settings.getTheme().next());
                    applyTheme();
                    invalidate();
                }, settingsHits);
        drawSettingRow(canvas, left, right, top + (h + gap), h, "Фигуры",
                settings.getPieceStyle().label, () -> {
                    settings.setPieceStyle(settings.getPieceStyle().next());
                    loadPieceBitmaps();
                    invalidate();
                }, settingsHits);
        drawSettingRow(canvas, left, right, top + 2 * (h + gap), h, "Подсказки",
                onOff(settings.hintsEnabled()), () -> {
                    settings.setHints(!settings.hintsEnabled());
                    invalidate();
                }, settingsHits);
        drawSettingRow(canvas, left, right, top + 3 * (h + gap), h, "Вибрация",
                onOff(settings.hapticsEnabled()), () -> {
                    settings.setHaptics(!settings.hapticsEnabled());
                    if (settings.hapticsEnabled()) tapHaptic();
                    invalidate();
                }, settingsHits);
        drawSettingRow(canvas, left, right, top + 4 * (h + gap), h, "Координаты",
                onOff(settings.coordinatesEnabled()), () -> {
                    settings.setCoordinates(!settings.coordinatesEnabled());
                    invalidate();
                }, settingsHits);
        drawSettingRow(canvas, left, right, top + 5 * (h + gap), h, "Синхронизация",
                syncLabel, () -> {
                    if (syncAction != null) syncAction.run();
                    tapHaptic();
                    invalidate();
                }, settingsHits);

        drawDoneButton(canvas, "Готово", () -> {
            screen = returnScreen;
            invalidate();
        }, settingsHits);

        text.setTextSize(Math.max(10f, unit * 0.022f));
        text.setColor(cMuted);
        float resetY = unit * 0.925f;
        canvas.drawText("Сбросить вид", width / 2f, resetY, text);
        RectF reset = new RectF(width / 2f - unit * 0.14f, resetY - unit * 0.033f,
                width / 2f + unit * 0.14f, resetY + unit * 0.022f);
        settingsHits.add(new Hit(reset, () -> {
            settings.resetLook();
            applyTheme();
            loadPieceBitmaps();
            tapHaptic();
            invalidate();
        }));
    }

    private void drawSettingRow(Canvas canvas, float left, float right, float top, float h,
                                String label, String value, Runnable action, List<Hit> hits) {
        RectF row = new RectF(left, top, right, top + h);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cPanel);
        canvas.drawRoundRect(row, unit * 0.028f, unit * 0.028f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.2f);
        paint.setColor(cEdge);
        canvas.drawRoundRect(row, unit * 0.028f, unit * 0.028f, paint);

        text.setTextAlign(Paint.Align.LEFT);
        text.setTextSize(Math.max(12f, unit * 0.029f));
        text.setColor(cText);
        canvas.drawText(label, row.left + unit * 0.038f,
                row.centerY() + text.getTextSize() * 0.34f, text);
        text.setTextAlign(Paint.Align.CENTER);

        float chipW = unit * 0.285f;
        float chipH = unit * 0.067f;
        RectF chip = new RectF(row.right - unit * 0.018f - chipW,
                row.centerY() - chipH / 2f, row.right - unit * 0.018f,
                row.centerY() + chipH / 2f);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(withAlpha(cAccent, 0x16));
        canvas.drawRoundRect(chip, chipH / 2f, chipH / 2f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1f);
        paint.setColor(withAlpha(cAccent, 0x66));
        canvas.drawRoundRect(chip, chipH / 2f, chipH / 2f, paint);
        text.setTextSize(Math.max(9f, unit * 0.021f));
        text.setColor(cAccent);
        canvas.drawText(value, chip.centerX(),
                chip.centerY() + text.getTextSize() * 0.34f, text);

        hits.add(new Hit(row, action));
    }

    private String onOff(boolean value) {
        return value ? "Вкл" : "Выкл";
    }

    private void drawDoneButton(Canvas canvas, String label, Runnable action, List<Hit> hits) {
        float w = width * 0.46f;
        float h = unit * 0.10f;
        float top = unit * 0.79f;
        RectF button = new RectF(width / 2f - w / 2f, top,
                width / 2f + w / 2f, top + h);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cAccent);
        canvas.drawRoundRect(button, h / 2f, h / 2f, paint);
        text.setTextSize(Math.max(14f, unit * 0.031f));
        text.setColor(COLOR_BUTTON_TEXT);
        canvas.drawText(label, button.centerX(),
                button.centerY() + text.getTextSize() * 0.34f, text);
        hits.add(new Hit(button, action));
    }

    // ---------------------------------------------------------------- game

    private void drawGame(Canvas canvas) {
        if (menuOpen) {
            // Hide the top and bottom bars while the sheet is open so their
            // icons do not peek through outside the round menu circle.
            drawBoard(canvas);
            drawMenu(canvas);
            return;
        }
        drawGameTopBar(canvas);
        drawCaptured(canvas);
        drawBoard(canvas);
        drawBottomBar(canvas);

        if (promotionOpen) {
            drawPromotion(canvas);
        } else if (game.isGameOver() && !resultDismissed) {
            drawResult(canvas);
        }
    }

    private void drawGameTopBar(Canvas canvas) {
        float y = unit * 0.09f;
        float chevronX = width * 0.25f;
        RectF back = new RectF(chevronX - unit * 0.045f, y - unit * 0.045f,
                chevronX + unit * 0.045f, y + unit * 0.045f);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(1.8f, unit * 0.0045f));
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(cText);
        canvas.drawLine(chevronX + unit * 0.012f, y - unit * 0.018f,
                chevronX - unit * 0.008f, y, paint);
        canvas.drawLine(chevronX - unit * 0.008f, y,
                chevronX + unit * 0.012f, y + unit * 0.018f, paint);
        paint.setStrokeCap(Paint.Cap.BUTT);
        gameHits.add(new Hit(back, () -> {
            screen = Screen.HOME;
            game.clearSelection();
            invalidate();
        }));

        float pillW = Math.min(unit * 0.42f, 215f);
        float pillH = unit * 0.062f;
        RectF pill = new RectF(width / 2f - pillW / 2f, y - pillH / 2f,
                width / 2f + pillW / 2f, y + pillH / 2f);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cPanel);
        canvas.drawRoundRect(pill, pillH / 2f, pillH / 2f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1f);
        paint.setColor(cEdge);
        canvas.drawRoundRect(pill, pillH / 2f, pillH / 2f, paint);
        text.setTextSize(Math.max(10f, unit * 0.024f));
        text.setColor(statusColor());
        canvas.drawText(game.getStatusText(), pill.centerX(),
                pill.centerY() + text.getTextSize() * 0.34f, text);

        float avatarCx = width * 0.75f;
        float avatarR = unit * 0.036f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(withAlpha(cAccent, 0x20));
        canvas.drawCircle(avatarCx, y, avatarR, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.2f);
        paint.setColor(cAccent);
        canvas.drawCircle(avatarCx, y, avatarR, paint);
        drawBotAvatar(canvas, game.getBot(), avatarCx, y, avatarR * 1.12f);
        RectF botHit = new RectF(avatarCx - avatarR, y - avatarR,
                avatarCx + avatarR, y + avatarR);
        gameHits.add(new Hit(botHit, () -> openBots(Screen.GAME)));
    }

    private int statusColor() {
        if (game.isGameOver()) return cGold;
        if (game.isBotThinking()) return cMuted;
        if (game.getBoard().isKingAttacked()) return cRed;
        return cText;
    }

    private void drawCaptured(Canvas canvas) {
        float icon = Math.max(12f, unit * 0.032f);
        float y = boardTop - icon - 4f;
        float edge = width * 0.18f;
        drawCapturedRow(canvas, game.getCapturedByWhite(), edge, y, icon, false);
        drawCapturedRow(canvas, game.getCapturedByBlack(), width - edge, y, icon, true);
    }

    private void drawCapturedRow(Canvas canvas, List<Piece> pieces, float edge, float top,
                                 float size, boolean fromRight) {
        if (pieces.isEmpty()) return;
        int max = 10;
        int start = Math.max(0, pieces.size() - max);
        float gap = size * 0.82f;
        for (int i = start; i < pieces.size(); i++) {
            int index = i - start;
            float left = fromRight
                    ? edge - (index + 1) * gap
                    : edge + index * gap;
            Bitmap bitmap = pieceBitmaps.get(pieces.get(i).ordinal());
            if (bitmap == null) continue;
            RectF dst = new RectF(left, top, left + size, top + size);
            paint.setAlpha(ambient ? 120 : 210);
            canvas.drawBitmap(bitmap, null, dst, paint);
        }
        paint.setAlpha(255);
    }

    private void drawBoard(Canvas canvas) {
        int span = windowSpan();
        int startFile = windowStartFile(span);
        int startRank = windowStartRank(span);
        float cell = boardSize / span;
        Board board = game.getBoard();
        Square selected = game.getSelected();
        Move lastMove = game.getLastMove();
        Square checkSquare = null;
        if (board.isKingAttacked()) checkSquare = board.getKingSquare(board.getSideToMove());

        for (int displayRank = startRank; displayRank < startRank + span; displayRank++) {
            for (int displayFile = startFile; displayFile < startFile + span; displayFile++) {
                Square square = squareAt(displayFile, displayRank);
                int file = fileOf(square);
                int rank = rankOf(square);
                float left = boardLeft + (displayFile - startFile) * cell;
                float top = boardTop + (displayRank - startRank) * cell;
                RectF rect = new RectF(left, top, left + cell, top + cell);

                boolean light = ((file + rank) & 1) == 1;
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(ambient
                        ? (light ? COLOR_AMBIENT_LIGHT : COLOR_AMBIENT_DARK)
                        : (light ? cLight : cDark));
                canvas.drawRect(rect, paint);

                if (!ambient) {
                    if (lastMove != null && (lastMove.getFrom() == square || lastMove.getTo() == square)) {
                        paint.setColor(cLast);
                        canvas.drawRect(rect, paint);
                    }
                    if (selected == square) {
                        paint.setColor(cSelected);
                        canvas.drawRect(rect, paint);
                    }
                    if (checkSquare == square) {
                        paint.setColor(cCheck);
                        canvas.drawRect(rect, paint);
                    }
                }

                Piece piece = board.getPiece(square);
                if (piece != Piece.NONE) {
                    drawPiece(canvas, piece, rect, cell);
                }

                if (!ambient && settings.hintsEnabled() && selected != null && isTarget(square)) {
                    drawTarget(canvas, rect, cell, piece != Piece.NONE);
                }
            }
        }

        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(1.5f, unit * 0.004f));
        paint.setColor(withAlpha(cEdge, 0x99));
        canvas.drawRect(new RectF(boardLeft, boardTop, boardLeft + boardSize,
                boardTop + boardSize), paint);

        if (!ambient && settings.coordinatesEnabled()) {
            drawCoordinates(canvas, startFile, startRank, span, cell);
        }
    }

    private void drawCoordinates(Canvas canvas, int startFile, int startRank, int span, float cell) {
        text.setTextAlign(Paint.Align.LEFT);
        text.setTextSize(Math.max(7f, cell * 0.15f));
        text.setColor(withAlpha(cText, 0xAA));
        for (int displayRank = startRank; displayRank < startRank + span; displayRank++) {
            Square square = squareAt(startFile, displayRank);
            int rank = rankOf(square) + 1;
            float top = boardTop + (displayRank - startRank) * cell;
            canvas.drawText(String.valueOf(rank), boardLeft + cell * 0.06f,
                    top + cell * 0.20f, text);
        }
        for (int displayFile = startFile; displayFile < startFile + span; displayFile++) {
            Square square = squareAt(displayFile, startRank + span - 1);
            int file = fileOf(square);
            float left = boardLeft + (displayFile - startFile) * cell;
            float bottom = boardTop + boardSize;
            canvas.drawText(String.valueOf((char) ('a' + file)).toUpperCase(Locale.US),
                    left + cell * 0.06f, bottom - cell * 0.06f, text);
        }
        text.setTextAlign(Paint.Align.CENTER);
    }

    private boolean isTarget(Square square) {
        for (Move move : game.getSelectedMoves()) {
            if (move.getTo() == square) return true;
        }
        return false;
    }

    private void drawTarget(Canvas canvas, RectF rect, float cell, boolean capture) {
        float cx = rect.centerX();
        float cy = rect.centerY();
        paint.setStyle(capture ? Paint.Style.STROKE : Paint.Style.FILL);
        paint.setStrokeWidth(Math.max(2.5f, cell * 0.06f));
        paint.setColor(cAccent);
        if (capture) {
            canvas.drawCircle(cx, cy, cell * 0.37f, paint);
        } else {
            canvas.drawCircle(cx, cy, Math.max(3f, cell * 0.13f), paint);
        }
    }

    private void drawPiece(Canvas canvas, Piece piece, RectF rect, float cell) {
        Bitmap bitmap = pieceBitmaps.get(piece.ordinal());
        if (bitmap == null) {
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(piece.getPieceSide() == Side.WHITE ? Color.WHITE : Color.BLACK);
            canvas.drawCircle(rect.centerX(), rect.centerY(), cell * 0.34f, paint);
            text.setTextSize(cell * 0.42f);
            text.setColor(piece.getPieceSide() == Side.WHITE ? Color.BLACK : Color.WHITE);
            String symbol = piece.getFenSymbol();
            canvas.drawText(symbol == null ? "?" : symbol, rect.centerX(),
                    rect.centerY() + cell * 0.14f, text);
            return;
        }
        float inset = cell * 0.075f;
        RectF dst = new RectF(rect.left + inset, rect.top + inset,
                rect.right - inset, rect.bottom - inset);
        paint.setAlpha(ambient ? 145 : 255);
        canvas.drawBitmap(bitmap, null, dst, paint);
        paint.setAlpha(255);
    }

    private void drawBottomBar(Canvas canvas) {
        // One large, unambiguous button under the board. Everything else lives
        // in the menu, so nothing important sits in the clipped round corners.
        float buttonWidth = boardSize * 0.56f;
        float buttonHeight = Math.min(52f, Math.max(38f, boardSize * 0.115f));
        float top = boardTop + boardSize + 6f;
        RectF button = new RectF(width / 2f - buttonWidth / 2f, top,
                width / 2f + buttonWidth / 2f, top + buttonHeight);

        paint.setStyle(Paint.Style.FILL);
        paint.setColor(cAccent);
        canvas.drawRoundRect(button, buttonHeight / 2f, buttonHeight / 2f, paint);

        float dotsX = button.left + buttonHeight * 0.42f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(COLOR_BUTTON_TEXT);
        for (int i = -1; i <= 1; i++) {
            canvas.drawCircle(dotsX, button.centerY() + i * buttonHeight * 0.19f,
                    Math.max(1.6f, buttonHeight * 0.045f), paint);
        }

        text.setTextSize(Math.min(24f, Math.max(16f, boardSize * 0.055f)));
        text.setColor(COLOR_BUTTON_TEXT);
        canvas.drawText("Меню", button.centerX() + buttonHeight * 0.16f,
                button.centerY() + text.getTextSize() * 0.34f, text);
        gameHits.add(new Hit(button, () -> {
            menuOpen = true;
            invalidate();
        }));
    }

    private void drawMenu(Canvas canvas) {
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(COLOR_DIM);
        canvas.drawRect(0, 0, width, height, paint);

        paint.setColor(cPanel);
        canvas.drawCircle(width / 2f, height / 2f, unit * 0.48f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.5f);
        paint.setColor(cEdge);
        canvas.drawCircle(width / 2f, height / 2f, unit * 0.48f, paint);

        text.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        text.setTextSize(Math.max(21f, unit * 0.052f));
        text.setColor(cText);
        canvas.drawText("Меню", width / 2f, unit * 0.135f, text);
        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        text.setTextSize(Math.max(10f, unit * 0.022f));
        text.setColor(cMuted);
        canvas.drawText("Партия · " + game.getBot().name + " · " + game.getColorChoice().label,
                width / 2f, unit * 0.175f, text);

        float closeX = width * 0.77f;
        float closeY = unit * 0.135f;
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(2.2f, unit * 0.0055f));
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(cMuted);
        float arm = unit * 0.019f;
        canvas.drawLine(closeX - arm, closeY - arm, closeX + arm, closeY + arm, paint);
        canvas.drawLine(closeX + arm, closeY - arm, closeX - arm, closeY + arm, paint);
        paint.setStrokeCap(Paint.Cap.BUTT);
        menuHits.add(new Hit(new RectF(closeX - unit * 0.05f, closeY - unit * 0.05f,
                closeX + unit * 0.05f, closeY + unit * 0.05f), () -> {
            menuOpen = false;
            invalidate();
        }));

        String[] items = {
                "Новая партия",
                "Сменить бота",
                "Настройки",
                game.getColorChoice().label,
                "Перевернуть",
                "Отменить ход",
                "Сдаться",
                "Полная доска"
        };
        float gap = unit * 0.016f;
        float buttonW = unit * 0.365f;
        float buttonH = unit * 0.135f;
        float gridLeft = width / 2f - buttonW - gap / 2f;
        float gridTop = unit * 0.225f;
        float rowGap = unit * 0.016f;
        for (int i = 0; i < items.length; i++) {
            int col = i % 2;
            int row = i / 2;
            RectF button = new RectF(gridLeft + col * (buttonW + gap),
                    gridTop + row * (buttonH + rowGap),
                    gridLeft + col * (buttonW + gap) + buttonW,
                    gridTop + row * (buttonH + rowGap) + buttonH);
            boolean primary = i == 0;
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(primary ? cAccent : (i == 6 ? withAlpha(cRed, 0x18) : cPanel));
            canvas.drawRoundRect(button, unit * 0.032f, unit * 0.032f, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(primary ? 1.5f : 1.2f);
            paint.setColor(primary ? cAccent : (i == 6 ? withAlpha(cRed, 0x88) : cEdge));
            canvas.drawRoundRect(button, unit * 0.032f, unit * 0.032f, paint);

            int iconColor = primary ? COLOR_BUTTON_TEXT : (i == 6 ? cRed : cAccent);
            float iconCx = button.left + unit * 0.047f;
            float iconCy = button.centerY();
            drawMenuIcon(canvas, i, iconCx, iconCy, unit * 0.045f, iconColor);

            text.setTextAlign(Paint.Align.LEFT);
            text.setTextSize(Math.max(11f, unit * 0.026f));
            text.setColor(primary ? COLOR_BUTTON_TEXT : (i == 6 ? cRed : cText));
            canvas.drawText(items[i], button.left + unit * 0.088f,
                    button.centerY() + text.getTextSize() * 0.34f, text);
            text.setTextAlign(Paint.Align.CENTER);
            final int index = i;
            menuHits.add(new Hit(button, () -> runMenuAction(index)));
        }
    }

    private void drawMenuIcon(Canvas canvas, int index, float cx, float cy,
                              float size, int color) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(1.7f, size * 0.16f));
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(color);
        float half = size / 2f;
        switch (index) {
            case 0:
                canvas.drawLine(cx - half, cy, cx + half, cy, paint);
                canvas.drawLine(cx, cy - half, cx, cy + half, paint);
                break;
            case 1: {
                Bitmap knight = pieceBitmaps.get(Piece.WHITE_KNIGHT.ordinal());
                if (knight != null) {
                    RectF dst = new RectF(cx - half, cy - half, cx + half, cy + half);
                    canvas.drawBitmap(knight, null, dst, paint);
                }
                break;
            }
            case 2:
                paint.setStyle(Paint.Style.STROKE);
                paint.setColor(color);
                for (int i = -1; i <= 1; i++) {
                    float y = cy + i * size * 0.28f;
                    canvas.drawLine(cx - half, y, cx + half, y, paint);
                    paint.setStyle(Paint.Style.FILL);
                    canvas.drawCircle(cx + (i == 0 ? 0 : i * size * 0.22f), y,
                            size * 0.08f, paint);
                    paint.setStyle(Paint.Style.STROKE);
                }
                break;
            case 3:
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(cLight);
                canvas.drawCircle(cx - size * 0.18f, cy, size * 0.30f, paint);
                paint.setColor(cDark);
                canvas.drawCircle(cx + size * 0.18f, cy, size * 0.30f, paint);
                paint.setStyle(Paint.Style.STROKE);
                paint.setColor(color);
                canvas.drawCircle(cx - size * 0.18f, cy, size * 0.30f, paint);
                canvas.drawCircle(cx + size * 0.18f, cy, size * 0.30f, paint);
                break;
            case 4:
                canvas.drawLine(cx - half, cy - half * 0.55f, cx + half, cy - half * 0.55f, paint);
                canvas.drawLine(cx - half, cy + half * 0.55f, cx + half, cy + half * 0.55f, paint);
                canvas.drawLine(cx + half, cy - half * 0.55f, cx + half, cy - half * 0.05f, paint);
                canvas.drawLine(cx - half, cy + half * 0.05f, cx - half, cy + half * 0.55f, paint);
                canvas.drawLine(cx + half, cy - half * 0.05f, cx + half - size * 0.14f, cy - half * 0.05f, paint);
                canvas.drawLine(cx - half, cy + half * 0.05f, cx - half + size * 0.14f, cy + half * 0.05f, paint);
                break;
            case 5:
                canvas.drawArc(new RectF(cx - half, cy - half, cx + half, cy + half),
                        35f, 260f, false, paint);
                canvas.drawLine(cx - half * 0.95f, cy - half * 0.45f,
                        cx - half * 0.95f, cy - half * 0.95f, paint);
                canvas.drawLine(cx - half * 0.95f, cy - half * 0.95f,
                        cx - half * 0.45f, cy - half * 0.95f, paint);
                break;
            case 6:
                canvas.drawLine(cx - half * 0.55f, cy - half, cx - half * 0.55f, cy + half, paint);
                Path flag = new Path();
                flag.moveTo(cx - half * 0.55f, cy - half);
                flag.lineTo(cx + half * 0.75f, cy - half * 0.30f);
                flag.lineTo(cx - half * 0.55f, cy + half * 0.32f);
                flag.close();
                paint.setStyle(Paint.Style.FILL);
                canvas.drawPath(flag, paint);
                break;
            case 7:
            default:
                paint.setStyle(Paint.Style.STROKE);
                paint.setColor(color);
                float box = size * 0.34f;
                canvas.drawRect(cx - half, cy - half, cx - half + box, cy - half + box, paint);
                canvas.drawRect(cx + half - box, cy - half, cx + half, cy - half + box, paint);
                canvas.drawRect(cx - half, cy + half - box, cx - half + box, cy + half, paint);
                canvas.drawRect(cx + half - box, cy + half - box, cx + half, cy + half, paint);
                break;
        }
        paint.setStrokeCap(Paint.Cap.BUTT);
        paint.setStyle(Paint.Style.FILL);
    }

    private void runMenuAction(int index) {
        switch (index) {
            case 0:
                startNewGame();
                break;
            case 1:
                openBots(Screen.GAME);
                break;
            case 2:
                openSettings(Screen.GAME);
                break;
            case 3:
                game.cycleColorAndNewGame();
                gameStarted = true;
                resultDismissed = false;
                menuOpen = false;
                screen = Screen.GAME;
                break;
            case 4:
                game.flip();
                menuOpen = false;
                break;
            case 5:
                game.undo();
                menuOpen = false;
                resultDismissed = false;
                break;
            case 6:
                game.resign();
                menuOpen = false;
                break;
            case 7:
            default:
                game.clearSelection();
                menuOpen = false;
                break;
        }
        invalidate();
    }

    private void drawPromotion(Canvas canvas) {
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(COLOR_DIM);
        canvas.drawRect(0, 0, width, height, paint);

        RectF panel = new RectF(width * 0.14f, height * 0.16f,
                width * 0.86f, height * 0.84f);
        paint.setColor(cPanel);
        canvas.drawRoundRect(panel, 24f, 24f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(2f);
        paint.setColor(cEdge);
        canvas.drawRoundRect(panel, 24f, 24f, paint);

        text.setTextSize(Math.max(16f, unit * 0.047f));
        text.setColor(cText);
        canvas.drawText("Выбери фигуру", width / 2f, panel.top + 40f, text);

        PieceType[] types = {PieceType.QUEEN, PieceType.ROOK, PieceType.BISHOP, PieceType.KNIGHT};
        String[] labels = {"Ферзь", "Ладья", "Слон", "Конь"};
        float gap = 10f;
        float cellW = (panel.width() - gap * 3f) / 2f;
        float cellH = (panel.height() - 70f - gap * 3f) / 2f;
        for (int i = 0; i < 4; i++) {
            int col = i % 2;
            int row = i / 2;
            RectF button = new RectF(
                    panel.left + gap + col * (cellW + gap),
                    panel.top + 56f + row * (cellH + gap),
                    panel.left + gap + col * (cellW + gap) + cellW,
                    panel.top + 56f + row * (cellH + gap) + cellH);
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(withAlpha(cAccent, 0x12));
            canvas.drawRoundRect(button, 16f, 16f, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1.5f);
            paint.setColor(cEdge);
            canvas.drawRoundRect(button, 16f, 16f, paint);

            Piece promotion = Piece.make(game.getPlayerSide(), types[i]);
            Bitmap bitmap = pieceBitmaps.get(promotion.ordinal());
            if (bitmap != null) {
                float size = Math.min(button.width(), button.height()) * 0.54f;
                RectF dst = new RectF(button.centerX() - size / 2f,
                        button.centerY() - size / 2f - 5f,
                        button.centerX() + size / 2f,
                        button.centerY() + size / 2f - 5f);
                canvas.drawBitmap(bitmap, null, dst, paint);
            }
            text.setTextSize(Math.max(11f, unit * 0.028f));
            text.setColor(cMuted);
            canvas.drawText(labels[i], button.centerX(), button.bottom - 10f, text);
            final Piece choice = promotion;
            promotionHits.add(new Hit(button, () -> {
                game.playPromotion(promotionFrom, promotionTo, choice);
                promotionOpen = false;
                promotionFrom = null;
                promotionTo = null;
                invalidate();
            }));
        }
    }

    private void drawResult(Canvas canvas) {
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(COLOR_DIM);
        canvas.drawRect(0, 0, width, height, paint);

        RectF panel = new RectF(width * 0.12f, height * 0.24f,
                width * 0.88f, height * 0.76f);
        paint.setColor(cPanel);
        canvas.drawRoundRect(panel, 24f, 24f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(2f);
        paint.setColor(cEdge);
        canvas.drawRoundRect(panel, 24f, 24f, paint);

        text.setTextSize(Math.max(17f, unit * 0.050f));
        text.setColor(cGold);
        canvas.drawText(game.getResultText(), width / 2f, panel.top + 54f, text);

        String[] labels = {"Новая", "Доска", "Меню"};
        float gap = 8f;
        float buttonW = (panel.width() - 24f - gap * 2f) / 3f;
        float buttonH = Math.max(40f, panel.height() * 0.22f);
        float top = panel.bottom - buttonH - 18f;
        for (int i = 0; i < labels.length; i++) {
            RectF button = new RectF(panel.left + 12f + i * (buttonW + gap), top,
                    panel.left + 12f + i * (buttonW + gap) + buttonW, top + buttonH);
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(i == 0 ? cAccent : cPanel);
            canvas.drawRoundRect(button, 12f, 12f, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1f);
            paint.setColor(i == 0 ? cAccent : cEdge);
            canvas.drawRoundRect(button, 12f, 12f, paint);
            text.setTextSize(Math.max(12f, unit * 0.033f));
            text.setColor(i == 0 ? COLOR_BUTTON_TEXT : cText);
            canvas.drawText(labels[i], button.centerX(),
                    button.centerY() + text.getTextSize() * 0.34f, text);
            final int index = i;
            resultHits.add(new Hit(button, () -> runResultAction(index)));
        }
    }

    private void runResultAction(int index) {
        if (index == 0) {
            startNewGame();
        } else if (index == 1) {
            resultDismissed = true;
        } else {
            resultDismissed = true;
            menuOpen = true;
        }
        invalidate();
    }

    // ------------------------------------------------------------ actions

    private void startNewGame() {
        lastPly = 0;
        game.newGame();
        gameStarted = true;
        screen = Screen.GAME;
        menuOpen = false;
        promotionOpen = false;
        resultDismissed = false;
        invalidate();
    }

    private void openBots(Screen from) {
        returnScreen = from;
        botsScroll = 0f;
        botsDragging = false;
        engineSliderDragging = false;
        screen = Screen.BOTS;
        menuOpen = false;
        invalidate();
    }

    private void openSettings(Screen from) {
        returnScreen = from;
        screen = Screen.SETTINGS;
        menuOpen = false;
        invalidate();
    }

    private void tapHaptic() {
        performHaptic(HapticFeedbackConstants.VIRTUAL_KEY);
    }

    private void performHaptic(int constant) {
        if (settings.hapticsEnabled()) {
            performHapticFeedback(constant);
        }
    }

    // -------------------------------------------------------------- touch

    @Override
    public boolean onTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        float x = event.getX();
        float y = event.getY();

        if (ambient) return true;

        if (screen == Screen.BOTS) {
            if (action == MotionEvent.ACTION_DOWN) {
                if (engineSliderHit != null && engineSliderHit.contains(x, y)) {
                    engineSliderDragging = true;
                    setEngineSliderFromX(x);
                    return true;
                }
                botsDownY = y;
                botsDownScroll = botsScroll;
                botsDragging = false;
                return true;
            }
            if (action == MotionEvent.ACTION_MOVE) {
                if (engineSliderDragging) {
                    setEngineSliderFromX(x);
                    return true;
                }
                float dy = botsDownY - y;
                if (Math.abs(dy) > unit * 0.012f) {
                    botsDragging = true;
                    botsScroll = Math.max(0f,
                            Math.min(botsMaxScroll, botsDownScroll + dy));
                    invalidate();
                }
                return true;
            }
            if (action == MotionEvent.ACTION_CANCEL) {
                botsDragging = false;
                engineSliderDragging = false;
                return true;
            }
            if (action != MotionEvent.ACTION_UP) return true;
            if (engineSliderDragging) {
                setEngineSliderFromX(x);
                engineSliderDragging = false;
                return true;
            }
            if (botsDragging) {
                botsDragging = false;
                return true;
            }
            runHit(botHits, x, y);
            return true;
        }

        if (action != MotionEvent.ACTION_UP) return true;

        switch (screen) {
            case HOME:
                runHit(homeHits, x, y);
                return true;
            case SETTINGS:
                runHit(settingsHits, x, y);
                return true;
            case GAME:
            default:
                break;
        }

        if (menuOpen) {
            runHit(menuHits, x, y);
            return true;
        }
        if (promotionOpen) {
            runHit(promotionHits, x, y);
            return true;
        }
        if (game.isGameOver() && !resultDismissed) {
            runHit(resultHits, x, y);
            return true;
        }
        if (runHit(gameHits, x, y)) return true;
        if (isBoardPoint(x, y)) {
            handleBoardTap(x, y);
            return true;
        }
        return true;
    }

    private boolean runHit(List<Hit> hits, float x, float y) {
        for (Hit hit : hits) {
            if (hit.rect.contains(x, y)) {
                hit.action.run();
                return true;
            }
        }
        return false;
    }

    private boolean isBoardPoint(float x, float y) {
        return x >= boardLeft && x <= boardLeft + boardSize
                && y >= boardTop && y <= boardTop + boardSize;
    }

    private void handleBoardTap(float x, float y) {
        if (game.isBotThinking() || game.isGameOver()) return;
        int span = windowSpan();
        int startFile = windowStartFile(span);
        int startRank = windowStartRank(span);
        float cell = boardSize / span;
        int displayFile = startFile + (int) ((x - boardLeft) / cell);
        int displayRank = startRank + (int) ((y - boardTop) / cell);
        if (displayFile < 0 || displayFile >= 8 || displayRank < 0 || displayRank >= 8) return;
        Square square = squareAt(displayFile, displayRank);
        Square selected = game.getSelected();

        if (selected == null) {
            if (game.isOwnPiece(square)) {
                game.select(square);
                tapHaptic();
            }
            return;
        }

        if (square == selected) {
            game.clearSelection();
            return;
        }
        if (game.isOwnPiece(square)) {
            game.select(square);
            tapHaptic();
            return;
        }
        if (game.isLegalTarget(square)) {
            if (game.needsPromotion(square)) {
                promotionFrom = selected;
                promotionTo = square;
                promotionOpen = true;
                invalidate();
                return;
            }
            Move move = game.findMove(selected, square, Piece.NONE);
            if (move != null) game.playMove(move);
            return;
        }
        game.clearSelection();
    }

    /**
     * Keep the big 4x4 target for short-range pieces, but open the window
     * when a bishop, rook, queen or long pawn move needs a farther square.
     * The window always contains the selected piece and every legal target.
     */
    private int windowSpan() {
        Square selected = game.getSelected();
        if (selected == null) return 8;
        int minFile = displayFile(selected);
        int maxFile = minFile;
        int minRank = displayRank(selected);
        int maxRank = minRank;
        for (Move move : game.getSelectedMoves()) {
            int file = displayFile(move.getTo());
            int rank = displayRank(move.getTo());
            if (file < minFile) minFile = file;
            if (file > maxFile) maxFile = file;
            if (rank < minRank) minRank = rank;
            if (rank > maxRank) maxRank = rank;
        }
        int needed = Math.max(maxFile - minFile + 1, maxRank - minRank + 1);
        return Math.max(4, Math.min(8, needed));
    }

    private int windowStartFile(int span) {
        Square selected = game.getSelected();
        if (selected == null || span >= 8) return 0;
        int display = displayFile(selected);
        int start = Math.max(0, Math.min(8 - span, display - span / 2));
        int min = display;
        int max = display;
        for (Move move : game.getSelectedMoves()) {
            int file = displayFile(move.getTo());
            if (file < min) min = file;
            if (file > max) max = file;
        }
        if (start > min) start = min;
        if (start + span - 1 < max) start = max - span + 1;
        return Math.max(0, Math.min(8 - span, start));
    }

    private int windowStartRank(int span) {
        Square selected = game.getSelected();
        if (selected == null || span >= 8) return 0;
        int display = displayRank(selected);
        int start = Math.max(0, Math.min(8 - span, display - span / 2));
        int min = display;
        int max = display;
        for (Move move : game.getSelectedMoves()) {
            int rank = displayRank(move.getTo());
            if (rank < min) min = rank;
            if (rank > max) max = rank;
        }
        if (start > min) start = min;
        if (start + span - 1 < max) start = max - span + 1;
        return Math.max(0, Math.min(8 - span, start));
    }

    private int displayFile(Square square) {
        int file = fileOf(square);
        return game.isOrientationWhite() ? file : 7 - file;
    }

    private int displayRank(Square square) {
        int rank = rankOf(square);
        return game.isOrientationWhite() ? 7 - rank : rank;
    }

    private Square squareAt(int displayFile, int displayRank) {
        int file = game.isOrientationWhite() ? displayFile : 7 - displayFile;
        int rank = game.isOrientationWhite() ? 7 - displayRank : displayRank;
        return Square.values()[rank * 8 + file];
    }

    private static int fileOf(Square square) {
        return square.ordinal() % 8;
    }

    private static int rankOf(Square square) {
        return square.ordinal() / 8;
    }

    private static int withAlpha(int color, int alpha) {
        return (color & 0x00FFFFFF) | ((alpha & 0xFF) << 24);
    }

    @Override
    public boolean performClick() {
        super.performClick();
        return true;
    }
}
