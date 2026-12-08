package com.gambit.chess.wear;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.github.bhlangonijr.chesslib.Board;
import com.github.bhlangonijr.chesslib.MoveBackup;
import com.github.bhlangonijr.chesslib.Piece;
import com.github.bhlangonijr.chesslib.Side;
import com.github.bhlangonijr.chesslib.Square;
import com.github.bhlangonijr.chesslib.move.Move;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Random;

/**
 * The small native game model used by the watch UI.
 *
 * Chess rules live in chesslib; the bot is the same bundled Stockfish build
 * family as the phone app, compiled for the watch's 32-bit ARM ABI.
 */
final class GameController {
    private static final String TAG = "GambitWear";

    enum Difficulty {
        EASY("Легко", 3, 160),
        MEDIUM("Средне", 7, 420),
        HARD("Сложно", 11, 900);

        final String label;
        final int depth;
        final int movetime;

        Difficulty(String label, int depth, int movetime) {
            this.label = label;
            this.depth = depth;
            this.movetime = movetime;
        }

        Difficulty next() {
            Difficulty[] all = values();
            return all[(ordinal() + 1) % all.length];
        }
    }

    enum ColorChoice {
        WHITE("Белые", Side.WHITE),
        BLACK("Чёрные", Side.BLACK);

        final String label;
        final Side side;

        ColorChoice(String label, Side side) {
            this.label = label;
            this.side = side;
        }

        ColorChoice next() {
            ColorChoice[] all = values();
            return all[(ordinal() + 1) % all.length];
        }
    }

    interface Listener {
        void onGameChanged();

        void onEngineProgress(int depth);

        void onEngineError(String message);
    }

    private static final class MoveRecord {
        final Move move;
        final Piece captured;
        final Side mover;

        MoveRecord(Move move, Piece captured, Side mover) {
            this.move = move;
            this.captured = captured == null ? Piece.NONE : captured;
            this.mover = mover;
        }
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Listener listener;
    private final StockfishEngine engine;
    private final Random random = new Random();

    private Board board = new Board();
    private Side playerSide = Side.WHITE;
    private Difficulty difficulty = Difficulty.MEDIUM;
    private ColorChoice colorChoice = ColorChoice.WHITE;
    private boolean orientationWhite = true;
    private boolean botThinking;
    private boolean gameOver;
    private String statusText = "";
    private String resultText = "";
    private String engineError = "";
    private Move lastMove;
    private Square selected;
    private final List<Move> selectedMoves = new ArrayList<>();
    private final List<Piece> capturedByWhite = new ArrayList<>();
    private final List<Piece> capturedByBlack = new ArrayList<>();
    private final Deque<MoveRecord> history = new ArrayDeque<>();
    private int botGeneration;
    private int engineDepth;

    GameController(Context context, Listener listener) {
        this.listener = listener;
        File binary = new File(context.getApplicationInfo().nativeLibraryDir, "libstockfish.so");
        engine = new StockfishEngine(binary, 15_000L, 20_000L, 3_000L, 500L, 18_000L);
        resetState();
    }

    private void resetState() {
        board = new Board();
        playerSide = colorChoice.side;
        orientationWhite = playerSide == Side.WHITE;
        botThinking = false;
        gameOver = false;
        statusText = "";
        resultText = "";
        engineError = "";
        lastMove = null;
        selected = null;
        selectedMoves.clear();
        capturedByWhite.clear();
        capturedByBlack.clear();
        history.clear();
        engineDepth = 0;
        updateStatus();
    }

    void newGame() {
        cancelBot(false);
        resetState();
        notifyChanged();
        if (board.getSideToMove() != playerSide) startBotIfNeeded();
        else stopEngineInBackground();
    }

    Board getBoard() {
        return board;
    }

    Side getPlayerSide() {
        return playerSide;
    }

    boolean isOrientationWhite() {
        return orientationWhite;
    }

    Difficulty getDifficulty() {
        return difficulty;
    }

    ColorChoice getColorChoice() {
        return colorChoice;
    }

    boolean isBotThinking() {
        return botThinking;
    }

    boolean isGameOver() {
        return gameOver;
    }

    String getStatusText() {
        return statusText;
    }

    String getResultText() {
        return resultText;
    }

    String getEngineError() {
        return engineError;
    }

    int getEngineDepth() {
        return engineDepth;
    }

    Move getLastMove() {
        return lastMove;
    }

    Square getSelected() {
        return selected;
    }

    List<Move> getSelectedMoves() {
        return selectedMoves;
    }

    List<Piece> getCapturedByWhite() {
        return capturedByWhite;
    }

    List<Piece> getCapturedByBlack() {
        return capturedByBlack;
    }

    int getPlyCount() {
        return history.size();
    }

    boolean isOwnPiece(Square square) {
        if (square == null) return false;
        Piece piece = board.getPiece(square);
        return piece != Piece.NONE && piece.getPieceSide() == playerSide;
    }

    boolean select(Square square) {
        if (square == null || gameOver || botThinking) return false;
        if (board.getSideToMove() != playerSide) return false;
        Piece piece = board.getPiece(square);
        if (piece == Piece.NONE || piece.getPieceSide() != playerSide) return false;
        selected = square;
        selectedMoves.clear();
        for (Move move : board.legalMoves()) {
            if (move.getFrom() == square) selectedMoves.add(move);
        }
        notifyChanged();
        return true;
    }

    void clearSelection() {
        if (selected == null && selectedMoves.isEmpty()) return;
        selected = null;
        selectedMoves.clear();
        notifyChanged();
    }

    boolean isLegalTarget(Square square) {
        if (selected == null || square == null) return false;
        for (Move move : selectedMoves) {
            if (move.getTo() == square) return true;
        }
        return false;
    }

    boolean needsPromotion(Square to) {
        if (selected == null || to == null) return false;
        for (Move move : selectedMoves) {
            if (move.getTo() == to && move.getPromotion() != Piece.NONE) return true;
        }
        return false;
    }

    Move findMove(Square from, Square to, Piece promotion) {
        if (from == null || to == null) return null;
        for (Move move : board.legalMoves()) {
            if (move.getFrom() != from || move.getTo() != to) continue;
            if (promotion == null || promotion == Piece.NONE) {
                if (move.getPromotion() == Piece.NONE) return move;
            } else if (move.getPromotion() == promotion) {
                return move;
            }
        }
        return null;
    }

    void playPromotion(Square from, Square to, Piece promotion) {
        Move move = findMove(from, to, promotion);
        if (move != null) playMove(move);
    }

    void playMove(Move move) {
        if (move == null || gameOver) return;
        Piece moving = board.getPiece(move.getFrom());
        if (moving == Piece.NONE) return;
        if (!board.doMove(move)) return;

        Piece captured = Piece.NONE;
        if (!board.getBackup().isEmpty()) {
            MoveBackup backup = board.getBackup().getLast();
            if (backup != null) captured = backup.getCapturedPiece();
        }
        if (captured != null && captured != Piece.NONE) {
            if (moving.getPieceSide() == Side.WHITE) capturedByWhite.add(captured);
            else capturedByBlack.add(captured);
        }

        history.addLast(new MoveRecord(move, captured, moving.getPieceSide()));
        lastMove = move;
        selected = null;
        selectedMoves.clear();
        updateStatus();
        notifyChanged();

        if (!gameOver && board.getSideToMove() != playerSide) startBotIfNeeded();
    }

    private void updateStatus() {
        if (gameOver) {
            statusText = resultText;
            return;
        }
        if (board.isMated()) {
            gameOver = true;
            resultText = board.getSideToMove() == playerSide ? "Мат. Вы проиграли" : "Мат. Вы победили";
            statusText = resultText;
            return;
        }
        if (board.isStaleMate()) {
            gameOver = true;
            resultText = "Пат. Ничья";
            statusText = resultText;
            return;
        }
        if (board.isDraw()) {
            gameOver = true;
            resultText = "Ничья";
            statusText = resultText;
            return;
        }

        if (botThinking) {
            statusText = engineDepth > 0 ? "Бот думает · d" + engineDepth : "Бот думает…";
        } else if (board.getSideToMove() == playerSide) {
            statusText = board.isKingAttacked() ? "Шах! Ваш ход" : "Ваш ход";
        } else {
            statusText = board.isKingAttacked() ? "Шах! Ход бота" : "Ход бота";
        }
    }

    private void startBotIfNeeded() {
        if (gameOver || botThinking || board.getSideToMove() == playerSide) return;
        final int generation = ++botGeneration;
        botThinking = true;
        engineDepth = 0;
        updateStatus();
        notifyChanged();

        try {
            JSONArray positions = new JSONArray();
            JSONObject position = new JSONObject();
            position.put("ply", 0);
            position.put("fen", board.getFen());
            positions.put(position);

            engine.analyze(positions, difficulty.depth, difficulty.movetime, 1,
                    new StockfishEngine.Listener() {
                        @Override
                        public void onProgress(int done, int total, String bestMove, int depth,
                                               int targetDepth, String scoreType, int score) {
                            if (generation != botGeneration) return;
                            main.post(() -> {
                                if (generation != botGeneration) return;
                                engineDepth = depth;
                                updateStatus();
                                notifyChanged();
                                listener.onEngineProgress(depth);
                            });
                        }

                        @Override
                        public void onPosition(JSONObject result) {
                            if (generation != botGeneration) return;
                            final String uci = result == null ? "" : result.optString("bestMove", "");
                            main.post(() -> {
                                if (generation != botGeneration || gameOver) return;
                                botThinking = false;
                                Move move = findMoveByUci(uci);
                                if (move != null) playMove(move);
                                else fallbackBotMove();
                            });
                        }

                        @Override
                        public void onDone(boolean cancelled) {
                            if (generation != botGeneration) return;
                            main.post(() -> {
                                if (generation != botGeneration || !botThinking) return;
                                botThinking = false;
                                updateStatus();
                                notifyChanged();
                            });
                        }

                        @Override
                        public void onError(String message) {
                            if (generation != botGeneration) return;
                            main.post(() -> {
                                if (generation != botGeneration) return;
                                botThinking = false;
                                engineError = message == null ? "Ошибка движка" : message;
                                Log.w(TAG, "Stockfish: " + engineError);
                                updateStatus();
                                notifyChanged();
                                listener.onEngineError(engineError);
                                fallbackBotMove();
                            });
                        }
                    });
        } catch (JSONException e) {
            botThinking = false;
            engineError = "Не удалось передать позицию движку";
            Log.w(TAG, engineError, e);
            updateStatus();
            notifyChanged();
            fallbackBotMove();
        }
    }

    private Move findMoveByUci(String uci) {
        if (uci == null || uci.isEmpty()) return null;
        for (Move move : board.legalMoves()) {
            if (move.toString().equals(uci)) return move;
        }
        return null;
    }

    private void fallbackBotMove() {
        if (gameOver) return;
        List<Move> legal = board.legalMoves();
        if (legal.isEmpty()) {
            updateStatus();
            notifyChanged();
            return;
        }
        playMove(legal.get(random.nextInt(legal.size())));
    }

    private void cancelBot(boolean stopEngine) {
        botGeneration++;
        botThinking = false;
        engineDepth = 0;
        if (stopEngine) stopEngineInBackground();
    }

    /**
     * Stops an engine run that will not be replaced by a new bot search. When a
     * new search follows immediately, StockfishEngine.analyze() cancels the old
     * run itself; doing both concurrently could kill the new process.
     */
    private void stopEngineInBackground() {
        if (!engine.isBusy()) return;
        final StockfishEngine current = engine;
        new Thread(current::cancel, "gambit-wear-cancel").start();
    }

    void undo() {
        if (history.isEmpty()) return;
        MoveRecord last = history.peekLast();
        if (last == null) return;
        if (last.mover != playerSide && history.size() < 2) return;
        cancelBot(false);
        int count = last.mover != playerSide ? 2 : 1;
        for (int i = 0; i < count && !history.isEmpty(); i++) undoOne();
        gameOver = false;
        resultText = "";
        selected = null;
        selectedMoves.clear();
        updateStatus();
        notifyChanged();
        if (!gameOver && board.getSideToMove() != playerSide) startBotIfNeeded();
        else stopEngineInBackground();
    }

    private void undoOne() {
        MoveRecord record = history.pollLast();
        if (record == null) return;
        board.undoMove();
        if (record.captured != Piece.NONE) {
            List<Piece> list = record.mover == Side.WHITE ? capturedByWhite : capturedByBlack;
            for (int i = list.size() - 1; i >= 0; i--) {
                if (list.get(i) == record.captured) {
                    list.remove(i);
                    break;
                }
            }
        }
        lastMove = history.isEmpty() ? null : history.peekLast().move;
    }

    void resign() {
        if (gameOver) return;
        cancelBot(false);
        stopEngineInBackground();
        gameOver = true;
        resultText = "Вы сдались";
        statusText = resultText;
        notifyChanged();
    }

    void flip() {
        orientationWhite = !orientationWhite;
        notifyChanged();
    }

    void cycleDifficulty() {
        difficulty = difficulty.next();
        updateStatus();
        notifyChanged();
    }

    void cycleColorAndNewGame() {
        colorChoice = colorChoice.next();
        newGame();
    }

    void close() {
        botGeneration++;
        final StockfishEngine current = engine;
        new Thread(current::close, "gambit-wear-close").start();
    }

    private void notifyChanged() {
        if (Looper.myLooper() == Looper.getMainLooper()) listener.onGameChanged();
        else main.post(listener::onGameChanged);
    }
}
