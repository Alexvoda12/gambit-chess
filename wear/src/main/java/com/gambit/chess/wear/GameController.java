package com.gambit.chess.wear;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.github.bhlangonijr.chesslib.Board;
import com.github.bhlangonijr.chesslib.MoveBackup;
import com.github.bhlangonijr.chesslib.Piece;
import com.github.bhlangonijr.chesslib.PieceType;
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

    enum Bot {
        TIM("tim", "Тим", "Весёлый новичок", 600, "US", 0, 0, 2, 100),
        MARY("mary", "Мэри", "Любит простые размены", 750, "CA", 1, 0, 3, 140),
        MARK("mark", "Марк", "Знает дебютные ловушки", 900, "DE", 2, 0, 4, 190),
        BORIS("boris", "Борис", "Крепкая защита", 1050, "RU", 3, 0, 5, 250),
        SOFIA("sofia", "София", "Играет быстро и смело", 1200, "BR", 4, 1, 6, 320),
        AISHA("aisha", "Аиша", "Опасна в атаке", 1350, "US", 5, 1, 6, 380),
        ELENA("elena", "Елена", "Точный позиционный игрок", 1500, "ES", 6, 1, 7, 450),
        DANIEL("daniel", "Дэниел", "Уверенно разыгрывает дебют", 1650, "CA", 7, 1, 8, 540),
        RAFAEL("rafael", "Рафаэль", "Считает варианты глубоко", 1800, "AR", 8, 1, 9, 650),
        ANNA("anna", "Анна", "Находит скрытые ресурсы", 1950, "FR", 9, 1, 9, 730),
        ZOYA("zoya", "Зоя", "Любит нестандартные идеи", 2100, "RU", 10, 2, 10, 850),
        OSCAR("oscar", "Оскар", "Мастер тактики", 2250, "NO", 11, 2, 10, 950),
        MIA("mia", "Мия", "Холодная и точная", 2400, "US", 12, 2, 11, 1100),
        KLARA("klara", "Клара", "Почти непобедима", 2550, "DE", 13, 2, 11, 1250),
        JAY("jay", "Джей", "Гроссмейстер атаки", 2700, "CA", 14, 2, 12, 1450),
        ALEXANDER("alexander", "Александр", "Финальный босс", 2800, "RU", 15, 2, 13, 1700),
        PROCESSOR("processor", "Движок", "Настраиваемая сложность", 1200, null, -1, 3, 6, 320),
        MITTENS("mittens", "Миттенс", "20 ходов слабый → Патрисия", 300, null, 16, 3, 1, 80);

        final String id;
        final String name;
        final String tag;
        final int rating;
        final String country;
        final int avatar;
        final int tier;
        final int depth;
        final int movetime;

        Bot(String id, String name, String tag, int rating, String country,
            int avatar, int tier, int depth, int movetime) {
            this.id = id;
            this.name = name;
            this.tag = tag;
            this.rating = rating;
            this.country = country;
            this.avatar = avatar;
            this.tier = tier;
            this.depth = depth;
            this.movetime = movetime;
        }

        String label() {
            return name;
        }

        String subtitle() {
            if (isMittens()) return "300→2800 · Патрисия";
            return rating + " · " + tag;
        }

        boolean isProcessor() {
            return this == PROCESSOR;
        }

        boolean isMittens() {
            return this == MITTENS;
        }

        static Bot byId(String id) {
            for (Bot bot : values()) {
                if (bot.id.equals(id)) return bot;
            }
            return SOFIA;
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

    private static final class MittensCandidate {
        final String uci;
        final double score;

        MittensCandidate(String uci, double score) {
            this.uci = uci;
            this.score = score;
        }
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Listener listener;
    private final StockfishEngine engine;
    private final Random random = new Random();
    private final WatchSettings settings;

    private Board board = new Board();
    private Side playerSide = Side.WHITE;
    private Bot bot;
    private ColorChoice colorChoice;
    private int processorRating;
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
    private String recordId = "";
    private long startedAt;
    private long updatedAt;
    private long finishedAt;

    GameController(Context context, WatchSettings settings, Listener listener) {
        this.settings = settings;
        this.listener = listener;
        this.bot = settings.getBot();
        this.colorChoice = settings.getColorChoice();
        this.processorRating = settings.getProcessorRating();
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
        recordId = "";
        startedAt = 0L;
        updatedAt = 0L;
        finishedAt = 0L;
        updateStatus();
    }

    void newGame() {
        cancelBot(false);
        resetState();
        recordId = "watch-" + System.currentTimeMillis();
        startedAt = System.currentTimeMillis();
        updatedAt = startedAt;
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

    Bot getBot() {
        return bot;
    }

    int getProcessorRating() {
        return processorRating;
    }

    String getBotSubtitle() {
        if (bot.isProcessor()) return processorRating + " · настраиваемый";
        return bot.subtitle();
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
        updatedAt = System.currentTimeMillis();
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
            if (finishedAt == 0L) finishedAt = System.currentTimeMillis();
            return;
        }
        if (board.isStaleMate()) {
            gameOver = true;
            resultText = "Пат. Ничья";
            statusText = resultText;
            if (finishedAt == 0L) finishedAt = System.currentTimeMillis();
            return;
        }
        if (board.isDraw()) {
            gameOver = true;
            resultText = "Ничья";
            statusText = resultText;
            if (finishedAt == 0L) finishedAt = System.currentTimeMillis();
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

        if (shouldBlunder()) {
            botThinking = false;
            fallbackBotMove();
            return;
        }

        try {
            JSONArray positions = new JSONArray();
            JSONObject position = new JSONObject();
            position.put("ply", 0);
            position.put("fen", board.getFen());
            positions.put(position);

            engine.analyze(positions, activeDepth(), activeMovetime(),
                    bot.isMittens() ? 5 : 1, activeSkill(),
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
                                String chosen = uci;
                                if (bot.isMittens()) {
                                    double progress = mittensProgress();
                                    if (progress > 0) {
                                        chosen = chooseMittensMove(result, uci, progress);
                                    }
                                }
                                Move move = findMoveByUci(chosen);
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
        finishedAt = 0L;
        updatedAt = System.currentTimeMillis();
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
        updatedAt = System.currentTimeMillis();
        finishedAt = updatedAt;
        notifyChanged();
    }

    void flip() {
        orientationWhite = !orientationWhite;
        notifyChanged();
    }

    void setBot(Bot value) {
        if (value == null || value == bot) return;
        bot = value;
        settings.setBot(value);
        updateStatus();
        notifyChanged();
    }

    void setProcessorRating(int value) {
        processorRating = Math.max(600, Math.min(2800, (value / 100) * 100));
        settings.setProcessorRating(processorRating);
        if (bot.isProcessor()) {
            updateStatus();
            notifyChanged();
        }
    }

    private int strengthRating() {
        if (bot.isMittens()) return isMittensPatricia() ? 2800 : 300;
        return bot.isProcessor() ? processorRating : bot.rating;
    }

    private int botMovesMade() {
        int moves = 0;
        for (MoveRecord record : history) {
            if (record.mover != playerSide) moves++;
        }
        return moves;
    }

    boolean isMittensPatricia() {
        return bot.isMittens() && botMovesMade() >= 20;
    }

    private double mittensProgress() {
        return isMittensPatricia() ? 1.0 : 0.0;
    }

    private int activeDepth() {
        if (!bot.isProcessor() && !bot.isMittens()) return bot.depth;
        if (bot.isMittens() && !isMittensPatricia()) return 1;
        int rating = strengthRating();
        return Math.max(2, Math.min(14, 2 + (rating - 600) / 170));
    }

    private int activeMovetime() {
        if (!bot.isProcessor() && !bot.isMittens()) return bot.movetime;
        if (bot.isMittens() && !isMittensPatricia()) return 80;
        int rating = strengthRating();
        return Math.max(120, Math.min(1900, 120 + (rating - 600) * 8 / 10));
    }

    private int activeSkill() {
        int rating = strengthRating();
        return Math.max(0, Math.min(20, (rating - 600 + 55) / 110));
    }

    /**
     * Occasional human-like blunder for weaker bots.  The native Stockfish
     * Skill Level already selects suboptimal moves; this adds the deliberate
     * mistake layer that makes 600-1200 feel like their label instead of a
     * shallow full-strength engine.
     */
    private boolean shouldBlunder() {
        if (bot.isMittens()) return !isMittensPatricia() && Math.random() < 0.55;
        int rating = strengthRating();
        if (rating >= 2000) return false;
        if (rating <= 600) return Math.random() < 0.22;
        int[] ratings = {600, 800, 1000, 1200, 1500, 1800, 2000};
        double[] chances = {0.22, 0.152, 0.096, 0.048, 0.024, 0.010, 0.0};
        double chance = 0.0;
        for (int i = 1; i < ratings.length; i++) {
            if (rating <= ratings[i]) {
                double t = (rating - ratings[i - 1]) / (double) (ratings[i] - ratings[i - 1]);
                chance = chances[i - 1] + (chances[i] - chances[i - 1]) * t;
                break;
            }
        }
        return Math.random() < chance;
    }

    private double candidateScore(JSONObject info) {
        double raw = info.optDouble("score", 0);
        if ("mate".equalsIgnoreCase(info.optString("scoreType", "cp"))) {
            return raw > 0 ? 100000 - raw * 1000 : -100000 - Math.abs(raw) * 1000;
        }
        return raw;
    }

    private int pieceValue(PieceType type) {
        if (type == PieceType.PAWN) return 1;
        if (type == PieceType.KNIGHT || type == PieceType.BISHOP) return 3;
        if (type == PieceType.ROOK) return 5;
        if (type == PieceType.QUEEN) return 9;
        return 0;
    }

    private int materialFor(Side side) {
        int score = 0;
        for (Square square : Square.values()) {
            if (square == Square.NONE) continue;
            Piece piece = board.getPiece(square);
            if (piece != null && piece != Piece.NONE && piece.getPieceSide() == side) {
                score += pieceValue(piece.getPieceType());
            }
        }
        return score;
    }

    private int totalMaterial() {
        return materialFor(Side.WHITE) + materialFor(Side.BLACK);
    }

    /**
     * Patricia-style move choice for Mittens.  Stockfish supplies the top
     * MultiPV candidates; we prefer checks, king attacks and pieces thrown
     * forward (including sacrifices), while mildly avoiding simplifications.
     * It never replaces the best move with an illegal or unseen candidate.
     */
    private String chooseMittensMove(JSONObject result, String fallback, double intensity) {
        if (result == null || intensity <= 0) return fallback;
        JSONArray multi = result.optJSONArray("multipv");
        if (multi == null || multi.length() < 2) return fallback;
        List<MittensCandidate> candidates = new ArrayList<>();
        double bestScore = 0;
        boolean haveBest = false;
        for (int i = 0; i < multi.length(); i++) {
            JSONObject info = multi.optJSONObject(i);
            if (info == null) continue;
            JSONArray pv = info.optJSONArray("pv");
            if (pv == null || pv.length() == 0) continue;
            String uci = pv.optString(0, "").trim().toLowerCase();
            if (!uci.matches("[a-h][1-8][a-h][1-8][qrbn]?")) continue;
            double score = candidateScore(info);
            if (!haveBest) {
                bestScore = score;
                haveBest = true;
            }
            candidates.add(new MittensCandidate(uci, score));
        }
        if (candidates.isEmpty()) return fallback;

        Side botSide = board.getSideToMove();
        Side enemySide = botSide == Side.WHITE ? Side.BLACK : Side.WHITE;
        int material = materialFor(botSide);
        int totalBefore = totalMaterial();
        double deficit = Math.max(0, -material);
        double bestTotal = Double.NEGATIVE_INFINITY;
        String bestUci = fallback;
        for (MittensCandidate candidate : candidates) {
            Move move = findMoveByUci(candidate.uci);
            if (move == null) continue;
            Piece moving = board.getPiece(move.getFrom());
            if (moving == null || moving == Piece.NONE) continue;
            PieceType type = moving.getPieceType();
            if (!board.doMove(move)) continue;
            double aggression = 0;
            try {
                if (board.isKingAttacked()) aggression += 60;
                boolean enPrise = false;
                for (Move reply : board.legalMoves()) {
                    if (reply.getTo() == move.getTo()) {
                        enPrise = true;
                        break;
                    }
                }
                if (enPrise) aggression += 130 + pieceValue(type) * 28;
                if (type != PieceType.KING && type != PieceType.PAWN) {
                    Square king = board.getKingSquare(enemySide);
                    if (king != null && king != Square.NONE) {
                        int to = move.getTo().ordinal();
                        int ks = king.ordinal();
                        int df = Math.abs((to % 8) - (ks % 8));
                        int dr = Math.abs((to / 8) - (ks / 8));
                        int dist = Math.max(df, dr);
                        if (dist <= 2) aggression += 50;
                        else if (dist <= 3) aggression += 22;
                    }
                }
                int totalAfter = totalMaterial();
                if (totalAfter < totalBefore) {
                    aggression -= Math.min(60, (totalBefore - totalAfter) * 4);
                }
            } finally {
                board.undoMove();
            }
            // Being down material feeds Patricia's attacking bias.
            aggression *= 1 + Math.min(0.55, deficit * 0.12);
            double evalLoss = Math.max(0, bestScore - candidate.score);
            double total = aggression * intensity - evalLoss * 0.35;
            if (total > bestTotal) {
                bestTotal = total;
                bestUci = candidate.uci;
            }
        }
        return bestUci;
    }

    void setColorChoice(ColorChoice value) {
        if (value == null) return;
        colorChoice = value;
        settings.setColorChoice(value);
        updateStatus();
        notifyChanged();
    }

    void cycleColorAndNewGame() {
        setColorChoice(colorChoice.next());
        newGame();
    }

    void close() {
        botGeneration++;
        final StockfishEngine current = engine;
        new Thread(current::close, "gambit-wear-close").start();
    }

    boolean hasMoves() {
        return !history.isEmpty();
    }

    String getRecordId() {
        return recordId;
    }

    long getUpdatedAt() {
        return updatedAt;
    }

    JSONObject toSyncJson() {
        JSONObject out = new JSONObject();
        try {
            out.put("id", recordId);
            out.put("botId", bot.id);
            out.put("botName", bot.name);
            out.put("botRating", bot.isProcessor() ? processorRating : bot.rating);
            out.put("botCountry", bot.country == null ? JSONObject.NULL : bot.country);
            out.put("botAvatar", bot.avatar);
            out.put("playerColor", playerSide == Side.WHITE ? "w" : "b");
            out.put("status", gameOver ? "finished" : "open");
            out.put("result", resultToken());
            out.put("resultText", resultText);
            out.put("reason", resultReason());
            out.put("startedAt", startedAt);
            out.put("updatedAt", updatedAt == 0L ? System.currentTimeMillis() : updatedAt);
            out.put("finishedAt", finishedAt);
            JSONArray moves = new JSONArray();
            for (MoveRecord record : history) moves.put(record.move.toString());
            out.put("moves", moves);
        } catch (JSONException e) {
            Log.w(TAG, "Could not serialize game for sync", e);
        }
        return out;
    }

    boolean importFromPhone(JSONObject state) {
        if (state == null) return false;
        JSONArray games = state.optJSONArray("games");
        if (games == null) return false;
        JSONObject record = null;
        long best = -1L;
        for (int i = 0; i < games.length(); i++) {
            JSONObject candidate = games.optJSONObject(i);
            if (candidate == null) continue;
            if (!"open".equals(candidate.optString("status", "open"))) continue;
            JSONArray moves = candidate.optJSONArray("moves");
            if (moves == null || moves.length() == 0) continue;
            long at = candidate.optLong("updatedAt", 0L);
            if (record == null || at > best) {
                record = candidate;
                best = at;
            }
        }
        if (record == null) return false;
        JSONArray moves = record.optJSONArray("moves");
        if (moves == null || moves.length() == 0) return false;
        String remoteId = record.optString("id", "");
        if (!gameOver && history.size() > 0) {
            if (!recordId.equals(remoteId)) return false;
            if (history.size() >= moves.length()) return false;
        }

        GameController.Bot nextBot = Bot.byId(record.optString("botId", bot.id));
        int nextProcessor = processorRating;
        if (nextBot.isProcessor()) {
            nextProcessor = record.optInt("botRating", processorRating);
            nextProcessor = Math.max(600, Math.min(2800, (nextProcessor / 100) * 100));
        }
        ColorChoice nextColor = "b".equals(record.optString("playerColor", "w"))
                ? ColorChoice.BLACK : ColorChoice.WHITE;

        cancelBot(false);
        stopEngineInBackground();
        resetState();
        bot = nextBot;
        processorRating = nextProcessor;
        colorChoice = nextColor;
        playerSide = colorChoice.side;
        orientationWhite = playerSide == Side.WHITE;
        settings.setBot(bot);
        if (bot.isProcessor()) settings.setProcessorRating(processorRating);
        settings.setColorChoice(colorChoice);

        recordId = remoteId.isEmpty() ? "watch-" + System.currentTimeMillis() : remoteId;
        startedAt = record.optLong("startedAt", System.currentTimeMillis());
        updatedAt = record.optLong("updatedAt", System.currentTimeMillis());
        finishedAt = 0L;

        for (int i = 0; i < moves.length(); i++) {
            String uci = moves.optString(i, "");
            Move move = findMoveByUci(uci);
            if (move == null) break;
            Piece moving = board.getPiece(move.getFrom());
            if (moving == Piece.NONE) break;
            if (!board.doMove(move)) break;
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
        }
        updateStatus();

        if ("finished".equals(record.optString("status", "open"))) {
            gameOver = true;
            String remoteResult = record.optString("result", "*");
            String remoteText = record.optString("resultText", "");
            if (remoteText != null && !remoteText.isEmpty()
                    && !remoteText.startsWith("Мат") && !remoteText.startsWith("Пат")) {
                resultText = remoteText;
            } else if (resultText == null || resultText.isEmpty()) {
                if ("1-0".equals(remoteResult)) {
                    resultText = playerSide == Side.WHITE ? "Победа" : "Вы проиграли";
                } else if ("0-1".equals(remoteResult)) {
                    resultText = playerSide == Side.BLACK ? "Победа" : "Вы проиграли";
                } else {
                    resultText = "Ничья";
                }
            }
            statusText = resultText;
            finishedAt = record.optLong("finishedAt", updatedAt);
        }

        notifyChanged();
        if (!gameOver && board.getSideToMove() != playerSide) startBotIfNeeded();
        return true;
    }

    private String resultToken() {
        if (!gameOver) return "*";
        if (resultText.contains("победили")) return playerSide == Side.WHITE ? "1-0" : "0-1";
        if (resultText.contains("проиграли") || resultText.contains("сдались")) {
            return playerSide == Side.WHITE ? "0-1" : "1-0";
        }
        return "1/2-1/2";
    }

    private String resultReason() {
        if (!gameOver) return "";
        if (resultText.startsWith("Мат")) return "checkmate";
        if (resultText.startsWith("Пат") || resultText.contains("Ничья")) return "draw";
        if (resultText.contains("сдались")) return "resign";
        return "finished";
    }

    private void notifyChanged() {
        if (Looper.myLooper() == Looper.getMainLooper()) listener.onGameChanged();
        else main.post(listener::onGameChanged);
    }
}
