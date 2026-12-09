package com.gambit.chess.wear;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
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
 * A canvas-first watch board.
 *
 * The full 8x8 board is always visible. Selecting a piece switches to a 4x4
 * window around it, which turns a 21dp square into an 84dp target without
 * hiding the board behind a dialog.
 */
final class ChessView extends View {
    private static final int COLOR_BG = 0xFF121512;
    private static final int COLOR_PANEL = 0xFF1C231C;
    private static final int COLOR_PANEL_EDGE = 0xFF3A4A34;
    private static final int COLOR_LIGHT = 0xFFEEEED2;
    private static final int COLOR_DARK = 0xFF769656;
    private static final int COLOR_AMBIENT_LIGHT = 0xFF252B24;
    private static final int COLOR_AMBIENT_DARK = 0xFF121512;
    private static final int COLOR_TEXT = 0xFFF2F5F0;
    private static final int COLOR_MUTED = 0xFF9AA39A;
    private static final int COLOR_ACCENT = 0xFF81B64C;
    private static final int COLOR_GOLD = 0xFFF0B93B;
    private static final int COLOR_RED = 0xFFE85D4A;
    private static final int COLOR_LAST = 0x66F0B93B;
    private static final int COLOR_SELECTED = 0x6681B64C;
    private static final int COLOR_CHECK = 0x99E85D4A;
    private static final int COLOR_DIM = 0xD9000000;

    private static final class Hit {
        final RectF rect;
        final Runnable action;

        Hit(RectF rect, Runnable action) {
            this.rect = rect;
            this.action = action;
        }
    }

    private final GameController game;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Map<Integer, Bitmap> pieceBitmaps = new HashMap<>();
    private final List<Hit> mainHits = new ArrayList<>();
    private final List<Hit> menuHits = new ArrayList<>();
    private final List<Hit> promotionHits = new ArrayList<>();
    private final List<Hit> resultHits = new ArrayList<>();

    private float width;
    private float height;
    private float boardSize;
    private float boardLeft;
    private float boardTop;
    private boolean ambient;
    private boolean menuOpen;
    private boolean promotionOpen;
    private boolean resultDismissed;
    private Square promotionFrom;
    private Square promotionTo;
    private int lastPly;

    ChessView(Context context, GameController game) {
        super(context);
        this.game = game;
        setFocusable(true);
        setFocusableInTouchMode(true);
        setClickable(true);
        setKeepScreenOn(false);
        text.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        text.setTextAlign(Paint.Align.CENTER);
        loadPieceBitmaps(context);
    }

    private void loadPieceBitmaps(Context context) {
        for (Piece piece : Piece.values()) {
            if (piece == Piece.NONE) continue;
            String symbol = piece.getFenSymbol();
            if (symbol == null || symbol.isEmpty()) continue;
            String name = (Character.isUpperCase(symbol.charAt(0)) ? "w" : "b")
                    + symbol.toLowerCase(Locale.US) + ".png";
            try (InputStream input = context.getAssets().open("pieces/night/" + name)) {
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
        if (ply > lastPly) {
            boolean check = game.getBoard().isKingAttacked();
            performHapticFeedback(check
                    ? HapticFeedbackConstants.LONG_PRESS
                    : HapticFeedbackConstants.VIRTUAL_KEY);
        }
        lastPly = ply;
        if (!game.isGameOver()) resultDismissed = false;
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
        if (game.isGameOver() && !resultDismissed) {
            resultDismissed = true;
            invalidate();
            return true;
        }
        if (game.getSelected() != null) {
            game.clearSelection();
            return true;
        }
        return false;
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        width = w;
        height = h;
        // 0.66 keeps the four board corners comfortably inside the round
        // 498px display, including the bottom corners near the bezel.
        boardSize = Math.min(width, height) * 0.66f;
        boardLeft = (width - boardSize) / 2f;
        boardTop = (height - boardSize) / 2f + height * 0.02f;
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (width <= 0 || height <= 0) return;

        canvas.drawColor(COLOR_BG);
        mainHits.clear();
        menuHits.clear();
        promotionHits.clear();
        resultHits.clear();

        if (menuOpen) {
            drawMenu(canvas);
            return;
        }

        drawMain(canvas);

        if (promotionOpen) {
            drawPromotion(canvas);
        } else if (game.isGameOver() && !resultDismissed) {
            drawResult(canvas);
        }

        if (game.isBotThinking() && !ambient) {
            postInvalidateDelayed(120);
        }
    }

    private void drawMain(Canvas canvas) {
        drawTopBar(canvas);
        drawCaptured(canvas);
        drawBoard(canvas);
        drawBottomBar(canvas);
    }

    private void drawTopBar(Canvas canvas) {
        text.setTextSize(Math.max(15f, width * 0.045f));
        text.setColor(statusColor());
        float statusY = Math.max(26f, boardTop * 0.47f);
        canvas.drawText(game.getStatusText(), width / 2f, statusY, text);
    }

    private int statusColor() {
        if (game.isGameOver()) return COLOR_GOLD;
        if (game.isBotThinking()) return COLOR_MUTED;
        if (game.getBoard().isKingAttacked()) return COLOR_RED;
        return COLOR_TEXT;
    }

    private void drawCaptured(Canvas canvas) {
        float icon = Math.max(12f, width * 0.032f);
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
                        : (light ? COLOR_LIGHT : COLOR_DARK));
                canvas.drawRect(rect, paint);

                if (!ambient) {
                    if (lastMove != null && (lastMove.getFrom() == square || lastMove.getTo() == square)) {
                        paint.setColor(COLOR_LAST);
                        canvas.drawRect(rect, paint);
                    }
                    if (selected == square) {
                        paint.setColor(COLOR_SELECTED);
                        canvas.drawRect(rect, paint);
                    }
                    if (checkSquare == square) {
                        paint.setColor(COLOR_CHECK);
                        canvas.drawRect(rect, paint);
                    }
                }

                Piece piece = board.getPiece(square);
                if (piece != Piece.NONE) {
                    drawPiece(canvas, piece, rect, cell);
                }

                if (!ambient && selected != null && isTarget(square)) {
                    drawTarget(canvas, rect, cell, piece != Piece.NONE);
                }
            }
        }

        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(Math.max(1.5f, width * 0.004f));
        paint.setColor(0x66000000);
        canvas.drawRect(new RectF(boardLeft, boardTop, boardLeft + boardSize,
                boardTop + boardSize), paint);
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
        paint.setColor(COLOR_ACCENT);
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
        float buttonWidth = boardSize * 0.52f;
        float buttonHeight = Math.min(52f, Math.max(38f, boardSize * 0.115f));
        float top = boardTop + boardSize + 6f;
        RectF button = new RectF(width / 2f - buttonWidth / 2f, top,
                width / 2f + buttonWidth / 2f, top + buttonHeight);

        paint.setStyle(Paint.Style.FILL);
        paint.setColor(COLOR_ACCENT);
        canvas.drawRoundRect(button, buttonHeight / 2f, buttonHeight / 2f, paint);

        text.setTextSize(Math.min(24f, Math.max(16f, boardSize * 0.055f)));
        text.setColor(0xFF102008);
        canvas.drawText("Меню", button.centerX(),
                button.centerY() + text.getTextSize() * 0.34f, text);
        mainHits.add(new Hit(button, () -> {
            menuOpen = true;
            invalidate();
        }));
    }

    private void drawMenu(Canvas canvas) {
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(COLOR_DIM);
        canvas.drawRect(0, 0, width, height, paint);

        RectF panel = new RectF(24f, 28f, width - 24f, height - 28f);
        paint.setColor(COLOR_PANEL);
        canvas.drawRoundRect(panel, 26f, 26f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(2f);
        paint.setColor(COLOR_PANEL_EDGE);
        canvas.drawRoundRect(panel, 26f, 26f, paint);

        text.setTextSize(Math.max(22f, width * 0.062f));
        text.setColor(COLOR_ACCENT);
        canvas.drawText("Gambit", width / 2f, panel.top + 42f, text);

        String[] items = {
                "Новая партия",
                "Сложность: " + game.getDifficulty().label,
                "Цвет: " + game.getColorChoice().label,
                "Перевернуть доску",
                "Полная доска 8×8",
                "Отменить ход",
                "Сдаться",
                "Закрыть"
        };
        float top = panel.top + 74f;
        float row = (panel.bottom - top - 12f) / items.length;
        text.setTextSize(Math.max(15f, width * 0.044f));
        for (int i = 0; i < items.length; i++) {
            RectF rowRect = new RectF(panel.left + 10f, top + i * row,
                    panel.right - 10f, top + (i + 1) * row);
            text.setColor(i == items.length - 1 ? COLOR_MUTED : COLOR_TEXT);
            canvas.drawText(items[i], width / 2f, rowRect.centerY() + text.getTextSize() * 0.34f, text);
            final int index = i;
            menuHits.add(new Hit(rowRect, () -> runMenuAction(index)));
        }

        if (!game.getEngineError().isEmpty()) {
            text.setTextSize(Math.max(11f, width * 0.029f));
            text.setColor(COLOR_RED);
            canvas.drawText("Движок: ошибка, играет запасной ход", width / 2f,
                    panel.bottom - 12f, text);
        }
    }

    private void runMenuAction(int index) {
        switch (index) {
            case 0:
                game.newGame();
                menuOpen = false;
                resultDismissed = false;
                break;
            case 1:
                game.cycleDifficulty();
                break;
            case 2:
                game.cycleColorAndNewGame();
                menuOpen = false;
                resultDismissed = false;
                break;
            case 3:
                game.flip();
                menuOpen = false;
                break;
            case 4:
                game.clearSelection();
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
        paint.setColor(COLOR_PANEL);
        canvas.drawRoundRect(panel, 24f, 24f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(2f);
        paint.setColor(COLOR_PANEL_EDGE);
        canvas.drawRoundRect(panel, 24f, 24f, paint);

        text.setTextSize(Math.max(16f, width * 0.047f));
        text.setColor(COLOR_TEXT);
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
            paint.setColor(0xFF283128);
            canvas.drawRoundRect(button, 16f, 16f, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1.5f);
            paint.setColor(COLOR_PANEL_EDGE);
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
            text.setTextSize(Math.max(11f, width * 0.028f));
            text.setColor(COLOR_MUTED);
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
        paint.setColor(COLOR_PANEL);
        canvas.drawRoundRect(panel, 24f, 24f, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(2f);
        paint.setColor(COLOR_PANEL_EDGE);
        canvas.drawRoundRect(panel, 24f, 24f, paint);

        text.setTextSize(Math.max(17f, width * 0.05f));
        text.setColor(COLOR_GOLD);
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
            paint.setColor(i == 0 ? COLOR_ACCENT : 0xFF283128);
            canvas.drawRoundRect(button, 12f, 12f, paint);
            text.setTextSize(Math.max(12f, width * 0.033f));
            text.setColor(i == 0 ? 0xFF102008 : COLOR_TEXT);
            canvas.drawText(labels[i], button.centerX(),
                    button.centerY() + text.getTextSize() * 0.34f, text);
            final int index = i;
            resultHits.add(new Hit(button, () -> runResultAction(index)));
        }
    }

    private void runResultAction(int index) {
        if (index == 0) {
            game.newGame();
            resultDismissed = false;
        } else if (index == 1) {
            resultDismissed = true;
        } else {
            resultDismissed = true;
            menuOpen = true;
        }
        invalidate();
    }

    @Override
    public boolean onTouchEvent(MotionEvent event) {
        if (event.getAction() != MotionEvent.ACTION_UP) return true;
        float x = event.getX();
        float y = event.getY();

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
        if (runHit(mainHits, x, y)) return true;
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
                performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            }
            return;
        }

        if (square == selected) {
            game.clearSelection();
            return;
        }
        if (game.isOwnPiece(square)) {
            game.select(square);
            performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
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

    @Override
    public boolean performClick() {
        super.performClick();
        return true;
    }
}
