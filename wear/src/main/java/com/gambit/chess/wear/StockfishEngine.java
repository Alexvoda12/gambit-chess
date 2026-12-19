package com.gambit.chess.wear;

import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Small UCI wrapper around the bundled Stockfish executable.
 *
 * The engine is deliberately kept outside the WebView thread.  It is started
 * for each request and stopped afterwards, so a wedged native process can
 * never leave the wrapper permanently busy.
 */
final class StockfishEngine {
    private static final String TAG = "GambitStockfish";

    interface Listener {
        void onProgress(int done, int total, String bestMove, int depth, int targetDepth,
                String scoreType, int score);

        void onPosition(JSONObject result);

        void onDone(boolean cancelled);

        void onError(String message);
    }

    interface BenchmarkListener {
        void onComplete(int nps);

        void onError(String message);
    }

    private static final String BENCHMARK_FEN =
            "r3k2r/p1ppqpb1/bn2pnp1/2pP4/1p2P3/2N2N2/PPQBBPPP/R3K2R w KQkq - 0 1";

    private static final long DEFAULT_ANALYSIS_TIMEOUT_MS = 170_000L;
    private static final long DEFAULT_BENCHMARK_TIMEOUT_MS = 20_000L;
    private static final long DEFAULT_SEARCH_TIMEOUT_BASE_MS = 10_000L;
    private static final long DEFAULT_SEARCH_TIMEOUT_PER_DEPTH_MS = 1_500L;
    private static final long DEFAULT_SEARCH_TIMEOUT_MAX_MS = 60_000L;
    private static final long READ_POLL_MS = 100L;
    private static final String EOF = new String("<gambit-stockfish-eof>");

    private final File binary;
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private final Object stdinLock = new Object();
    private final Object processLock = new Object();
    private final AtomicLong runSequence = new AtomicLong();
    private final long analysisTimeoutMs;
    private final long benchmarkTimeoutMs;
    private final long searchTimeoutBaseMs;
    private final long searchTimeoutPerDepthMs;
    private final long searchTimeoutMaxMs;

    private volatile Session session;
    private volatile Thread worker;
    private volatile Thread watchdog;
    private volatile long activeRunId;
    private volatile boolean requestTimedOut;
    private volatile boolean closed;
    private volatile boolean busy;
    private volatile int requestedDepth = 18;

    StockfishEngine(File binary) {
        this(binary, DEFAULT_ANALYSIS_TIMEOUT_MS, DEFAULT_BENCHMARK_TIMEOUT_MS,
                DEFAULT_SEARCH_TIMEOUT_BASE_MS, DEFAULT_SEARCH_TIMEOUT_PER_DEPTH_MS,
                DEFAULT_SEARCH_TIMEOUT_MAX_MS);
    }

    /** Visible for tests: allows short native timeouts without waiting minutes. */
    StockfishEngine(File binary, long analysisTimeoutMs, long benchmarkTimeoutMs,
                    long searchTimeoutBaseMs, long searchTimeoutPerDepthMs,
                    long searchTimeoutMaxMs) {
        this.binary = binary;
        this.analysisTimeoutMs = Math.max(1000L, analysisTimeoutMs);
        this.benchmarkTimeoutMs = Math.max(1000L, benchmarkTimeoutMs);
        this.searchTimeoutBaseMs = Math.max(1L, searchTimeoutBaseMs);
        this.searchTimeoutPerDepthMs = Math.max(1L, searchTimeoutPerDepthMs);
        this.searchTimeoutMaxMs = Math.max(1L, searchTimeoutMaxMs);
    }

    boolean isAvailable() {
        if (binary == null) return false;
        if (!binary.isFile()) return false;
        if (!binary.canExecute()) binary.setExecutable(true);
        return binary.canExecute();
    }

    boolean isBusy() {
        return busy;
    }

    /** Starts one analysis run.  A previous run is stopped first. */
    synchronized void analyze(JSONArray positions, int depth, int movetime, int multipv,
                              Listener listener) {
        analyze(positions, depth, movetime, multipv, -1, listener);
    }

    /** Starts one bot run with an optional Stockfish Skill Level (0-20, -1 = full). */
    synchronized void analyze(JSONArray positions, int depth, int movetime, int multipv,
                              int skill, Listener listener) {
        if (!prepareForRun()) {
            listener.onError("Движок уже занят");
            return;
        }
        if (!isAvailable()) {
            listener.onError("Stockfish не найден для этой архитектуры");
            return;
        }
        if (positions == null || positions.length() == 0) {
            listener.onError("Нет позиций для разбора");
            return;
        }
        busy = true;
        cancelled.set(false);
        requestedDepth = clamp(depth, 1, 30);
        Log.i(TAG, "Starting analysis: positions=" + positions.length() + " depth=" + requestedDepth
                + " skill=" + skill);
        worker = new Thread(() -> runAnalysis(positions, depth, movetime, multipv, skill, listener),
                "gambit-stockfish");
        try {
            worker.start();
        } catch (RuntimeException e) {
            Log.w(TAG, "Could not start analysis thread", e);
            worker = null;
            busy = false;
            listener.onError("Не удалось запустить поток Stockfish");
        }
    }

    synchronized void benchmark(BenchmarkListener listener) {
        if (!prepareForRun()) {
            listener.onError("Движок уже занят");
            return;
        }
        if (!isAvailable()) {
            listener.onError("Stockfish не найден для этой архитектуры");
            return;
        }
        busy = true;
        cancelled.set(false);
        worker = new Thread(() -> runBenchmark(listener), "gambit-stockfish-benchmark");
        try {
            worker.start();
        } catch (RuntimeException e) {
            Log.w(TAG, "Could not start benchmark thread", e);
            worker = null;
            busy = false;
            listener.onError("Не удалось запустить поток Stockfish");
        }
    }

    void setDepth(int depth) {
        requestedDepth = clamp(depth, 8, 30);
    }

    void cancel() {
        cancelled.set(true);
        Session s = session;
        if (s == null) return;
        try {
            send("stop");
        } catch (IOException e) {
            // A broken stdin means the process is already unusable.  Closing
            // it wakes the reader and lets the worker release "busy".
            stopProcess();
        }
    }

    synchronized void close() {
        closed = true;
        cancelled.set(true);
        cancel();
        Thread t = worker;
        if (t != null && t != Thread.currentThread()) {
            try {
                t.join(1200);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            if (t.isAlive()) t.interrupt();
        }
        stopProcess();
        worker = null;
        busy = false;
    }

    /**
     * Waits for an old worker, then forcibly resets a process that did not
     * react to a normal cancel.  This keeps one broken run from blocking all
     * subsequent reviews.
     */
    private boolean prepareForRun() {
        if (busy) {
            cancel();
            awaitIdle(1500L);
        }
        if (busy) {
            Log.w(TAG, "Previous Stockfish run did not stop; forcing process reset");
            stopProcess();
            Thread t = worker;
            if (t != null && t != Thread.currentThread()) t.interrupt();
            awaitIdle(800L);
        }
        return !busy;
    }

    private void awaitIdle(long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (busy && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(20L);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
    }

    private void runAnalysis(JSONArray positions, int depth, int movetime, int multipv,
                             int skill, Listener listener) {
        final int total = positions == null ? 0 : positions.length();
        final Run run = beginRun(analysisTimeoutMs);
        int done = 0;
        boolean wasCancelled = false;
        boolean terminalCancelled = false;
        String errorMessage = null;
        try {
            if (cancelled.get() || closed) {
                terminalCancelled = true;
                return;
            }
            startProcess();
            Log.i(TAG, "Stockfish process started");
            send("uci");
            readUntil("uciok", 8000L, run.deadlineNanos);
            send("setoption name Threads value 1");
            send("setoption name Hash value 16");
            send("setoption name MultiPV value " + clamp(multipv, 1, 5));
            if (skill >= 0) send("setoption name Skill Level value " + clamp(skill, 0, 20));
            send("setoption name UCI_ShowWDL value true");
            send("isready");
            readUntil("readyok", 8000L, run.deadlineNanos);

            for (int i = 0; i < total; i++) {
                if (cancelled.get() || closed) {
                    wasCancelled = true;
                    break;
                }
                JSONObject item = positions.getJSONObject(i);
                int ply = item.optInt("ply", i);
                String fen = item.optString("fen", "");
                if (fen.isEmpty() || fen.indexOf('\n') >= 0 || fen.indexOf('\r') >= 0) {
                    throw new IOException("Некорректная позиция");
                }

                send("position fen " + fen);
                int currentDepth = requestedDepth;
                String go = "go depth " + currentDepth;
                if (movetime > 0) go += " movetime " + clamp(movetime, 40, 5000);
                send(go);

                JSONObject result = readSearchResult(ply, fen, done, total, currentDepth,
                        movetime, listener, run.deadlineNanos);
                if (cancelled.get() || closed) {
                    wasCancelled = true;
                    break;
                }
                Log.d(TAG, "Analysis position complete ply=" + ply + " depth=" + result.optInt("depth", 0));
                listener.onPosition(result);
                done++;
                listener.onProgress(done, total,
                        result.optString("bestMove", ""),
                        result.optInt("depth", 0),
                        result.optInt("targetDepth", depth),
                        result.optJSONArray("multipv") != null && result.optJSONArray("multipv").length() > 0
                                ? result.optJSONArray("multipv").optJSONObject(0).optString("scoreType", "cp") : "cp",
                        result.optJSONArray("multipv") != null && result.optJSONArray("multipv").length() > 0
                                ? result.optJSONArray("multipv").optJSONObject(0).optInt("score", 0) : 0);
            }

            if (!wasCancelled && !cancelled.get() && !closed) {
                // Best effort: the results are already complete.  A broken
                // idle handshake must not turn a finished review into a crash.
                try {
                    send("isready");
                    readUntil("readyok", 3000L, run.deadlineNanos);
                } catch (EngineTimeoutException | EngineEofException | EngineProcessException e) {
                    Log.w(TAG, "Stockfish did not become idle after analysis", e);
                }
            }
            terminalCancelled = wasCancelled || cancelled.get() || closed;
            Log.i(TAG, "Analysis finished done=" + done + "/" + total
                    + " cancelled=" + terminalCancelled);
        } catch (EngineCancelledException e) {
            terminalCancelled = true;
        } catch (EngineTimeoutException e) {
            if (cancelled.get() || closed) {
                terminalCancelled = true;
            } else {
                errorMessage = timeoutMessage(e, "Stockfish не завершил разбор за отведённое время");
            }
        } catch (EngineEofException e) {
            if (cancelled.get() || closed) {
                terminalCancelled = true;
            } else if (requestTimedOut) {
                errorMessage = "Stockfish не завершил разбор за отведённое время";
            } else {
                Log.w(TAG, "Stockfish ended analysis unexpectedly", e);
                errorMessage = e.getMessage() == null
                        ? "Stockfish неожиданно завершил работу" : e.getMessage();
            }
        } catch (EngineProcessException e) {
            if (cancelled.get() || closed) {
                terminalCancelled = true;
            } else if (requestTimedOut) {
                errorMessage = "Stockfish не завершил разбор за отведённое время";
            } else {
                Log.w(TAG, "Stockfish process error", e);
                errorMessage = e.getMessage() == null
                        ? "Ошибка процесса Stockfish" : e.getMessage();
            }
        } catch (Exception e) {
            Log.w(TAG, "analysis failed", e);
            if (!wasCancelled && !cancelled.get() && !closed) {
                errorMessage = requestTimedOut
                        ? "Stockfish не завершил разбор за отведённое время"
                        : (e.getMessage() == null ? "Ошибка движка" : e.getMessage());
            } else {
                terminalCancelled = true;
            }
        } finally {
            try {
                finishRun(run.id);
            } finally {
                // Terminal callbacks are delivered only after the worker is
                // idle and the native process has been destroyed.
                if (errorMessage != null) listener.onError(errorMessage);
                else listener.onDone(terminalCancelled);
            }
        }
    }

    private void runBenchmark(BenchmarkListener listener) {
        final Run run = beginRun(benchmarkTimeoutMs);
        long startedAt = 0;
        int nodes = 0;
        int nps = 0;
        boolean completed = false;
        boolean wasCancelled = false;
        String errorMessage = null;
        try {
            if (cancelled.get() || closed) {
                wasCancelled = true;
                return;
            }
            startProcess();
            send("uci");
            readUntil("uciok", 8000L, run.deadlineNanos);
            send("setoption name Threads value 1");
            send("setoption name Hash value 16");
            send("setoption name MultiPV value 1");
            send("isready");
            readUntil("readyok", 8000L, run.deadlineNanos);

            send("position fen " + BENCHMARK_FEN);
            startedAt = System.nanoTime();
            send("go movetime 1500");
            while (true) {
                if (cancelled.get() || closed) {
                    wasCancelled = true;
                    return;
                }
                String line = readLine(5000L, run.deadlineNanos);
                if (line.startsWith("info ")) {
                    String[] tokens = line.trim().split("\\s+");
                    for (int i = 1; i + 1 < tokens.length; i++) {
                        if ("nodes".equals(tokens[i])) nodes = parseInt(tokens[++i], nodes);
                        else if ("nps".equals(tokens[i])) nps = parseInt(tokens[++i], nps);
                    }
                } else if (line.startsWith("bestmove")) {
                    break;
                }
            }
            long elapsedMs = Math.max(1, (System.nanoTime() - startedAt) / 1_000_000L);
            if (nps <= 0 && nodes > 0) nps = (int) Math.min(Integer.MAX_VALUE, nodes * 1000L / elapsedMs);
            if (cancelled.get() || closed) {
                wasCancelled = true;
                return;
            }
            if (nps <= 0) throw new IOException("Stockfish не сообщил NPS");
            completed = true;
        } catch (EngineCancelledException e) {
            wasCancelled = true;
        } catch (EngineTimeoutException e) {
            if (!cancelled.get() && !closed) {
                errorMessage = timeoutMessage(e, "Stockfish не завершил бенчмарк за отведённое время");
            }
        } catch (EngineEofException e) {
            if (!cancelled.get() && !closed) {
                if (requestTimedOut) {
                    errorMessage = "Stockfish не завершил бенчмарк за отведённое время";
                } else {
                    Log.w(TAG, "Stockfish ended benchmark unexpectedly", e);
                    errorMessage = e.getMessage() == null
                            ? "Stockfish неожиданно завершил работу" : e.getMessage();
                }
            }
        } catch (EngineProcessException e) {
            if (!cancelled.get() && !closed) {
                if (requestTimedOut) {
                    errorMessage = "Stockfish не завершил бенчмарк за отведённое время";
                } else {
                    Log.w(TAG, "Stockfish process error", e);
                    errorMessage = e.getMessage() == null
                            ? "Ошибка процесса Stockfish" : e.getMessage();
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "benchmark failed", e);
            if (!cancelled.get() && !closed) {
                errorMessage = requestTimedOut
                        ? "Stockfish не завершил бенчмарк за отведённое время"
                        : (e.getMessage() == null ? "Ошибка бенчмарка Stockfish" : e.getMessage());
            }
        } finally {
            try {
                finishRun(run.id);
            } finally {
                if (errorMessage != null) listener.onError(errorMessage);
                else if (completed && !wasCancelled) listener.onComplete(nps);
            }
        }
    }

    private Run beginRun(long timeoutMs) {
        long id = runSequence.incrementAndGet();
        activeRunId = id;
        requestTimedOut = false;
        long deadlineNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(Math.max(1L, timeoutMs));
        Run run = new Run(id, deadlineNanos);
        startWatchdog(run);
        return run;
    }

    private void finishRun(long runId) {
        Thread t = watchdog;
        watchdog = null;
        if (t != null) t.interrupt();
        cleanup();
        if (activeRunId == runId) activeRunId = 0L;
        if (worker == Thread.currentThread()) worker = null;
        busy = false;
    }

    private void startWatchdog(final Run run) {
        Thread t = new Thread(() -> {
            try {
                while (activeRunId == run.id && !cancelled.get() && !closed) {
                    long remaining = run.deadlineNanos - System.nanoTime();
                    if (remaining <= 0L) break;
                    long sleepMs = Math.max(1L,
                            Math.min(250L, TimeUnit.NANOSECONDS.toMillis(remaining)));
                    Thread.sleep(sleepMs);
                }
                if (activeRunId == run.id && !cancelled.get() && !closed
                        && System.nanoTime() >= run.deadlineNanos) {
                    requestTimedOut = true;
                    Log.w(TAG, "Native Stockfish request timeout; killing process");
                    stopProcess();
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }, "gambit-stockfish-watchdog");
        t.setDaemon(true);
        watchdog = t;
        t.start();
    }

    private String timeoutMessage(EngineTimeoutException e, String requestTimeoutMessage) {
        if (requestTimedOut || e.requestTimeout) return requestTimeoutMessage;
        return e.getMessage() == null ? requestTimeoutMessage : e.getMessage();
    }

    private void startProcess() throws IOException {
        stopProcess();
        if (closed || cancelled.get()) throw new EngineCancelledException();

        ProcessBuilder pb = new ProcessBuilder(binary.getAbsolutePath());
        pb.redirectErrorStream(true);
        pb.directory(binary.getParentFile());
        Process process = pb.start();
        Thread reader = null;
        try {
            BufferedWriter out = new BufferedWriter(
                    new OutputStreamWriter(process.getOutputStream(), StandardCharsets.UTF_8));
            BufferedReader in = new BufferedReader(
                    new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8));
            Session s = new Session(process, out, in);
            reader = new Thread(() -> readLoop(s), "gambit-stockfish-reader");
            reader.setDaemon(true);
            s.reader = reader;
            reader.start();
            synchronized (processLock) {
                if (closed || cancelled.get()) throw new EngineCancelledException();
                session = s;
            }
        } catch (IOException | RuntimeException e) {
            if (reader != null) reader.interrupt();
            killProcessHard(process);
            closeRawStreams(process);
            throw e;
        }
    }

    private void readLoop(Session s) {
        try {
            String line;
            while (!s.closed && (line = s.stdout.readLine()) != null) {
                if (s.closed) break;
                s.lines.put(line);
            }
        } catch (IOException e) {
            if (!s.closed) s.readError = e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            s.eof = true;
            s.lines.offer(EOF);
        }
    }

    private void send(String command) throws IOException {
        Session s = session;
        if (s == null || s.closed) throw new EngineProcessException("Движок не запущен");
        synchronized (stdinLock) {
            try {
                s.stdin.write(command);
                s.stdin.write('\n');
                s.stdin.flush();
            } catch (IOException e) {
                throw new EngineProcessException("Не удалось отправить команду Stockfish", e);
            }
        }
    }

    private void readUntil(String marker, long timeoutMs, long requestDeadlineNanos)
            throws IOException {
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(Math.max(1L, timeoutMs));
        while (true) {
            long remaining = deadline - System.nanoTime();
            if (remaining <= 0L) {
                throw new EngineTimeoutException("Stockfish не ответил: " + marker, false);
            }
            String line;
            try {
                line = readLine(Math.max(1L, TimeUnit.NANOSECONDS.toMillis(remaining)),
                        requestDeadlineNanos);
            } catch (EngineTimeoutException e) {
                if (e.requestTimeout) throw e;
                throw new EngineTimeoutException("Stockfish не ответил: " + marker, false);
            }
            if (line.startsWith(marker)) return;
        }
    }

    /**
     * Reads one UCI search and returns the best MultiPV snapshot.  A cancelled
     * search, EOF and a native timeout are reported as distinct exceptions;
     * null is never used to mean "cancelled".
     */
    private JSONObject readSearchResult(int ply, String fen, int done, int total, int targetDepth,
                                        int movetime, Listener listener,
                                        long requestDeadlineNanos) throws IOException {
        Map<Integer, JSONObject> lines = new HashMap<>();
        int maxDepth = 0;
        String bestMove = "";
        long lastProgressAt = 0;
        long searchDeadline = System.nanoTime()
                + TimeUnit.MILLISECONDS.toNanos(searchTimeoutMs(targetDepth, movetime));

        while (true) {
            if (cancelled.get() || closed) throw new EngineCancelledException();
            long remaining = searchDeadline - System.nanoTime();
            if (remaining <= 0L) {
                throw new EngineTimeoutException(
                        "Stockfish не завершил позицию за отведённое время", false);
            }
            String line;
            try {
                line = readLine(Math.max(1L, TimeUnit.NANOSECONDS.toMillis(remaining)),
                        requestDeadlineNanos);
            } catch (EngineTimeoutException e) {
                if (e.requestTimeout) throw e;
                throw new EngineTimeoutException(
                        "Stockfish не завершил позицию за отведённое время", false);
            }
            if (line.startsWith("info ")) {
                JSONObject info = parseInfo(line);
                if (info != null) {
                    int rank = info.optInt("rank", 1);
                    int d = info.optInt("depth", 0);
                    JSONObject prev = lines.get(rank);
                    if (prev == null || d >= prev.optInt("depth", 0)) {
                        lines.put(rank, info);
                    }
                    if (d > maxDepth) maxDepth = d;
                    long now = System.currentTimeMillis();
                    if (rank == 1 && (lastProgressAt == 0 || now - lastProgressAt >= 500)) {
                        JSONArray pv = info.optJSONArray("pv");
                        listener.onProgress(done, total,
                                pv == null || pv.length() == 0 ? "" : pv.optString(0),
                                d, targetDepth, info.optString("scoreType", "cp"), info.optInt("score", 0));
                        lastProgressAt = now;
                    }
                }
            } else if (line.startsWith("bestmove")) {
                String[] parts = line.trim().split("\\s+");
                if (parts.length >= 2 && !"(none)".equals(parts[1]) && !"0000".equals(parts[1])) {
                    bestMove = parts[1];
                }
                break;
            } else if (line.startsWith("info string ERROR")) {
                Log.w(TAG, line);
            }
        }

        List<JSONObject> sorted = new ArrayList<>(lines.values());
        sorted.sort(Comparator.comparingInt(o -> o.optInt("rank", 1)));
        JSONArray multi = new JSONArray();
        for (JSONObject o : sorted) multi.put(o);

        JSONObject result = new JSONObject();
        try {
            result.put("ply", ply);
            result.put("fen", fen);
            result.put("bestMove", bestMove);
            result.put("depth", maxDepth);
            result.put("targetDepth", targetDepth);
            result.put("multipv", multi);
        } catch (JSONException e) {
            throw new IOException("Не удалось собрать результат", e);
        }
        return result;
    }

    private long searchTimeoutMs(int depth, int movetime) {
        long byDepth = searchTimeoutBaseMs + Math.max(1, depth) * searchTimeoutPerDepthMs;
        long byMove = movetime > 0 ? Math.max(0L, movetime) * 4L : 0L;
        return Math.min(searchTimeoutMaxMs, Math.max(1000L, byDepth + byMove));
    }

    private String readLine(long timeoutMs, long requestDeadlineNanos) throws IOException {
        Session s = session;
        if (s == null) {
            if (requestTimedOut) {
                throw new EngineTimeoutException(
                        "Stockfish не завершил разбор за отведённое время", true);
            }
            throw new EngineProcessException("Движок не запущен");
        }
        long operationDeadline = System.nanoTime()
                + TimeUnit.MILLISECONDS.toNanos(Math.max(1L, timeoutMs));
        while (true) {
            if (cancelled.get() || closed) throw new EngineCancelledException();
            if (s.closed) {
                if (requestTimedOut) {
                    throw new EngineTimeoutException(
                            "Stockfish не завершил разбор за отведённое время", true);
                }
                throw new EngineProcessException("Процесс Stockfish остановлен");
            }
            long now = System.nanoTime();
            if (requestDeadlineNanos > 0L && now >= requestDeadlineNanos) {
                throw new EngineTimeoutException(
                        "Stockfish не завершил разбор за отведённое время", true);
            }
            if (now >= operationDeadline) {
                throw new EngineTimeoutException("Stockfish не отвечает", false);
            }
            long until = Math.min(operationDeadline,
                    requestDeadlineNanos > 0L ? requestDeadlineNanos : Long.MAX_VALUE);
            long waitMs = Math.max(1L,
                    Math.min(READ_POLL_MS, TimeUnit.NANOSECONDS.toMillis(until - now)));
            String line;
            try {
                line = s.lines.poll(waitMs, TimeUnit.MILLISECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new EngineCancelledException();
            }
            if (line == EOF) throw processEnded(s);
            if (line != null) {
                if (s.closed && requestTimedOut) {
                    throw new EngineTimeoutException(
                            "Stockfish не завершил разбор за отведённое время", true);
                }
                return line;
            }
            if (s.readError != null) {
                throw new EngineProcessException("Ошибка чтения вывода Stockfish", s.readError);
            }
            if (s.eof) throw processEnded(s);
        }
    }

    private IOException processEnded(Session s) {
        String message = "Stockfish неожиданно завершил работу";
        // EOF can be observed a few milliseconds before the OS reaps the
        // process.  Give it a short chance to expose its exit code.
        try {
            for (int i = 0; i < 5 && s.process.isAlive(); i++) {
                Thread.sleep(20L);
            }
            if (!s.process.isAlive()) {
                message += " (код " + s.process.exitValue() + ")";
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception ignored) {
        }
        if (s.readError != null) {
            return new EngineProcessException(message, s.readError);
        }
        return new EngineEofException(message);
    }

    private void cleanup() {
        stopProcess();
    }

    private void stopProcess() {
        Session s;
        synchronized (processLock) {
            s = session;
            session = null;
        }
        if (s == null) return;
        s.closed = true;
        // Process.destroyForcibly() is only a default destroy() on Android,
        // so a SIGSTOPped Stockfish would survive a normal cleanup forever.
        // Resolve the child PID and send SIGKILL explicitly.
        killProcessHard(s.process);
        // Close the raw pipe streams, not BufferedReader/BufferedWriter:
        // those wrappers synchronize on their own locks, and closing them from
        // another thread can block behind a reader stuck in readLine().
        closeRawStreams(s.process);
        if (s.reader != null) s.reader.interrupt();
    }

    private static void killProcessHard(Process process) {
        if (process == null) return;
        int pid = processPid(process);
        if (pid > 0 && process.isAlive()) {
            try {
                android.os.Process.sendSignal(pid, 9);
            } catch (Throwable e) {
                Log.w(TAG, "SIGKILL failed for Stockfish pid=" + pid, e);
            }
        }
        try {
            process.destroy();
        } catch (Throwable ignored) {
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                process.destroyForcibly();
            } catch (Throwable ignored) {
            }
        }
    }

    private static int processPid(Process process) {
        Class<?> cls = process.getClass();
        while (cls != null && cls != Object.class) {
            for (String fieldName : new String[]{"pid", "mPid"}) {
                try {
                    Field field = cls.getDeclaredField(fieldName);
                    field.setAccessible(true);
                    Object value = field.get(process);
                    if (value instanceof Number) {
                        int pid = ((Number) value).intValue();
                        if (pid > 0) return pid;
                    }
                } catch (Throwable ignored) {
                }
            }
            cls = cls.getSuperclass();
        }
        return findStockfishChildPid();
    }

    /**
     * Fallback for builds where ProcessImpl.pid is hidden by the platform:
     * find the direct child of this app whose cmdline points at Stockfish.
     */
    private static int findStockfishChildPid() {
        File[] entries = new File("/proc").listFiles();
        if (entries == null) return -1;
        int self = android.os.Process.myPid();
        for (File entry : entries) {
            String name = entry.getName();
            if (!isDigits(name)) continue;
            int ppid = readPpid(new File(entry, "status"));
            if (ppid != self) continue;
            String cmdline = readSmallFile(new File(entry, "cmdline"));
            if (cmdline.contains("libstockfish") || cmdline.contains("stockfish")) {
                try {
                    return Integer.parseInt(name);
                } catch (NumberFormatException ignored) {
                }
            }
        }
        return -1;
    }

    private static int readPpid(File status) {
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(new java.io.FileInputStream(status), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.startsWith("PPid:")) {
                    return parseInt(line.substring(5).trim(), -1);
                }
            }
        } catch (Exception ignored) {
        }
        return -1;
    }

    private static String readSmallFile(File file) {
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(new java.io.FileInputStream(file), StandardCharsets.UTF_8))) {
            char[] buffer = new char[256];
            int read = reader.read(buffer);
            return read > 0 ? new String(buffer, 0, read) : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    private static boolean isDigits(String value) {
        if (value == null || value.isEmpty()) return false;
        for (int i = 0; i < value.length(); i++) {
            if (!Character.isDigit(value.charAt(i))) return false;
        }
        return true;
    }

    private static void closeRawStreams(Process process) {
        try {
            process.getOutputStream().close();
        } catch (IOException ignored) {
        }
        try {
            process.getInputStream().close();
        } catch (IOException ignored) {
        }
        try {
            process.getErrorStream().close();
        } catch (IOException ignored) {
        }
    }

    private JSONObject parseInfo(String line) {
        String[] tokens = line.trim().split("\\s+");
        int depth = 0;
        int rank = 1;
        String scoreType = null;
        int score = 0;
        int[] wdl = null;
        List<String> pv = null;

        for (int i = 0; i < tokens.length; i++) {
            String t = tokens[i];
            if ("depth".equals(t) && i + 1 < tokens.length) {
                depth = parseInt(tokens[++i], 0);
            } else if ("multipv".equals(t) && i + 1 < tokens.length) {
                rank = parseInt(tokens[++i], 1);
            } else if ("score".equals(t) && i + 2 < tokens.length) {
                scoreType = tokens[++i];
                score = parseInt(tokens[++i], 0);
            } else if ("wdl".equals(t) && i + 3 < tokens.length) {
                wdl = new int[]{parseInt(tokens[++i], 0), parseInt(tokens[++i], 0),
                        parseInt(tokens[++i], 0)};
            } else if ("pv".equals(t)) {
                pv = new ArrayList<>();
                for (int j = i + 1; j < tokens.length; j++) pv.add(tokens[j]);
                break;
            }
        }
        if (scoreType == null || depth <= 0) return null;
        try {
            JSONObject o = new JSONObject();
            o.put("rank", rank);
            o.put("depth", depth);
            o.put("scoreType", scoreType);
            o.put("score", score);
            if (wdl != null) {
                JSONArray a = new JSONArray();
                a.put(wdl[0]);
                a.put(wdl[1]);
                a.put(wdl[2]);
                o.put("wdl", a);
            }
            if (pv != null) {
                JSONArray a = new JSONArray();
                for (String m : pv) a.put(m);
                o.put("pv", a);
            }
            return o;
        } catch (JSONException e) {
            return null;
        }
    }

    private static int parseInt(String s, int fallback) {
        try {
            return Integer.parseInt(s);
        } catch (Exception e) {
            return fallback;
        }
    }

    private static int clamp(int v, int min, int max) {
        return Math.max(min, Math.min(max, v));
    }

    private static final class Run {
        final long id;
        final long deadlineNanos;

        Run(long id, long deadlineNanos) {
            this.id = id;
            this.deadlineNanos = deadlineNanos;
        }
    }

    private static final class Session {
        final Process process;
        final BufferedWriter stdin;
        final BufferedReader stdout;
        final BlockingQueue<String> lines = new ArrayBlockingQueue<>(4096);
        volatile Thread reader;
        volatile boolean eof;
        volatile IOException readError;
        volatile boolean closed;

        Session(Process process, BufferedWriter stdin, BufferedReader stdout) {
            this.process = process;
            this.stdin = stdin;
            this.stdout = stdout;
        }
    }

    private static final class EngineCancelledException extends IOException {
        EngineCancelledException() {
            super("Stockfish остановлен");
        }
    }

    private static final class EngineTimeoutException extends IOException {
        final boolean requestTimeout;

        EngineTimeoutException(String message, boolean requestTimeout) {
            super(message);
            this.requestTimeout = requestTimeout;
        }
    }

    private static final class EngineEofException extends IOException {
        EngineEofException(String message) {
            super(message);
        }
    }

    private static final class EngineProcessException extends IOException {
        EngineProcessException(String message) {
            super(message);
        }

        EngineProcessException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
