/* Gambit Chess — background engine jobs.

   The chess engine in engine.js is plain JavaScript: a 2.2 s search on the bot's
   hardest level blocks the main thread if it runs there. Everything that needs a
   real search (bot replies, the analysis suggestion arrow, browser game review)
   goes through this small pool instead, so the interface keeps responding while
   the engine thinks.

   Usage:
     const job = App.engineSearch(fen, 2800, { time: 900 });
     job.promise.then(result => ...);   // result.uci / result.from / result.to
     job.cancel();                      // stops the search, rejects the promise

   If the browser has no Worker support the search falls back to the old
   synchronous behaviour, so the app never loses the feature. */
(function (global) {
  'use strict';

  const WORKER_URL = 'js/engine-worker.js';
  // Two workers are enough: a game screen runs at most one bot search, and the
  // analysis screen may ask for a suggestion arrow at the same time.
  const MAX_WORKERS = 2;

  const idle = [];
  const workers = new Set();
  const queue = [];
  const nativeJobs = new Map();
  let seq = 0;

  function nativeAvailable() {
    try {
      return !!(global.GambitNative && global.GambitNative.botAvailable
        && global.GambitNative.botAvailable());
    } catch (e) {
      return false;
    }
  }

  // Same strength curve as the watch: depth 2-14, 120-1880 ms, plus Stockfish
  // Skill Level 0-20 so low-rated bots actually play like their label. The
  // browser fallback keeps the JavaScript levels (blunder/random there).
  // Mittens' 300-rated phase goes below the normal bot floor: depth 1, 80 ms.
  function nativeStrength(rating) {
    const r = Math.max(300, Math.min(2800, Number(rating) || 1200));
    const weak = r < 600;
    return {
      depth: weak ? 1 : Math.max(2, Math.min(14, 2 + Math.floor((r - 600) / 170))),
      movetime: weak ? 80 : Math.max(120, Math.min(1900,
        120 + Math.floor((r - 600) * 8 / 10))),
      skill: Math.max(0, Math.min(20, Math.round((r - 600) / 110)))
    };
  }

  function uciResult(uci, depth) {
    const move = String(uci || '').toLowerCase();
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) return null;
    return {
      ok: true,
      uci: move,
      from: move.slice(0, 2),
      to: move.slice(2, 4),
      promotion: move.length > 4 ? move.slice(4) : '',
      score: 0,
      depth: Number(depth) || 0
    };
  }

  function onNativeEvent(raw) {
    let message;
    try {
      message = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (e) {
      return;
    }
    if (!message || !message.requestId) return;
    const job = nativeJobs.get(message.requestId);
    if (!job) return;
    const event = message.event;
    const payload = message.payload || {};
    if (event === 'position') {
      nativeJobs.delete(message.requestId);
      const result = uciResult(payload.bestMove, payload.depth || job.depth);
      if (result) {
        result.multipv = Array.isArray(payload.multipv) ? payload.multipv : [];
        settle(job, true, result);
      } else settle(job, false, new Error('Stockfish returned no move'));
    } else if (event === 'error') {
      nativeJobs.delete(message.requestId);
      settle(job, false, new Error(
        typeof payload === 'string' ? payload : (payload.message || 'Stockfish error')));
    } else if (event === 'done' && !job.settled) {
      nativeJobs.delete(message.requestId);
      settle(job, false, new Error('Stockfish returned no move'));
    }
  }

  function cancelledError() {
    const err = new Error('cancelled');
    err.name = 'AbortError';
    return err;
  }

  function createWorker() {
    const worker = new Worker(WORKER_URL);
    worker.job = null;
    worker.onmessage = (event) => onMessage(worker, event);
    worker.onerror = (event) => onError(worker, event);
    workers.add(worker);
    return worker;
  }

  function retire(worker) {
    worker.job = null;
    clearTimeout(worker.idleTimer);
    workers.delete(worker);
    const i = idle.indexOf(worker);
    if (i >= 0) idle.splice(i, 1);
    try { worker.terminate(); } catch (e) {}
  }

  function settle(job, ok, value) {
    if (job.settled) return;
    job.settled = true;
    clearTimeout(job.timer);
    job.timer = null;
    if (ok) job.resolve(value);
    else job.reject(value);
  }

  function onMessage(worker, event) {
    const job = worker.job;
    const data = event.data || {};
    if (!job || data.id !== job.id) return;
    worker.job = null;
    idle.push(worker);
    scheduleIdleExit(worker);
    if (data.ok) settle(job, true, data);
    else settle(job, false, new Error(data.error || 'Engine error'));
    pump();
  }

  function onError(worker, event) {
    const job = worker.job;
    retire(worker);
    if (job) settle(job, false, new Error((event && event.message) || 'Engine worker error'));
    pump();
  }

  // Two idle workers hold a copy of the engine each. Let them go after half a
  // minute so a long session on a small phone does not keep the memory.
  function scheduleIdleExit(worker) {
    clearTimeout(worker.idleTimer);
    worker.idleTimer = setTimeout(() => {
      if (worker.job || idle.indexOf(worker) < 0) return;
      retire(worker);
    }, 30000);
  }

  function pump() {
    while (queue.length) {
      const job = queue[0];
      if (job.cancelled) { queue.shift(); continue; }
      let worker = idle.pop();
      if (worker) clearTimeout(worker.idleTimer);
      if (!worker) {
        if (workers.size >= MAX_WORKERS) return;
        try {
          worker = createWorker();
        } catch (e) {
          queue.shift();
          settle(job, false, e);
          continue;
        }
      }
      queue.shift();
      job.worker = worker;
      worker.job = job;
      try {
        worker.postMessage({
          type: 'search',
          id: job.id,
          fen: job.fen,
          rating: job.rating,
          time: job.time,
          deterministic: job.deterministic
        });
      } catch (e) {
        retire(worker);
        job.worker = null;
        settle(job, false, e);
      }
    }
  }

  function cancelJob(job) {
    if (job.settled) return;
    job.cancelled = true;
    const i = queue.indexOf(job);
    if (i >= 0) queue.splice(i, 1);
    if (job.native) {
      nativeJobs.delete(job.requestId);
      try { global.GambitNative.botSearchCancel(job.requestId); } catch (e) {}
    }
    // A running search cannot be interrupted, so drop its worker and let the
    // next job start a fresh one.
    if (job.worker) {
      const worker = job.worker;
      job.worker = null;
      retire(worker);
    }
    settle(job, false, cancelledError());
    pump();
  }

  function startNative(job) {
    nativeJobs.set(job.requestId, job);
    try {
      global.GambitNative.botSearchStart(JSON.stringify({
        requestId: job.requestId,
        fen: job.fen,
        depth: job.depth,
        movetime: job.movetime,
        skill: job.skill,
        multipv: job.multipv
      }));
    } catch (e) {
      nativeJobs.delete(job.requestId);
      fallbackSearch(job);
    }
  }

  function fallbackSearch(job) {
    job.native = false;
    if (typeof Worker === 'undefined') runInline(job);
    else {
      queue.push(job);
      pump();
    }
  }

  // Synchronous fallback for environments without Web Workers. The move is
  // computed after a tick so callers can attach handlers and cancel first.
  function runInline(job) {
    setTimeout(() => {
      if (job.cancelled) return;
      let result = null;
      try {
        const engine = new global.ChessEngine.Engine();
        const found = engine.findBestMove(job.fen, job.rating, {
          time: job.time,
          deterministic: job.deterministic
        });
        if (found && found.move) {
          const move = found.move;
          const from = global.ChessEngine.util.squareName(move.from);
          const to = global.ChessEngine.util.squareName(move.to);
          const promo = move.promotion ? 'pnbrqk'[(move.promotion & 7) - 1] : '';
          result = {
            ok: true,
            uci: from + to + promo,
            from,
            to,
            promotion: promo,
            score: found.score,
            depth: found.depth,
            nodes: found.nodes,
            time: found.time
          };
        }
      } catch (e) {
        settle(job, false, e);
        return;
      }
      if (result) settle(job, true, result);
      else settle(job, false, new Error('No move'));
    }, 0);
  }

  function search(fen, rating, options) {
    const opts = options || {};
    const native = !!opts.native && nativeAvailable();
    const strength = nativeStrength(rating);
    const clockCap = Math.max(0, Number(opts.clockCap) || 0);
    const requestedTime = Math.max(50, Number(opts.time) || 500);
    const job = {
      id: ++seq,
      requestId: 'bot-' + seq + '-' + Date.now(),
      fen: String(fen),
      rating: Number(rating) || 1200,
      time: requestedTime,
      clockCap,
      depth: strength.depth,
      movetime: Math.min(strength.movetime,
        clockCap > 0 ? clockCap : strength.movetime),
      skill: strength.skill,
      multipv: Math.max(1, Math.min(5, Number(opts.multipv) || 1)),
      deterministic: !!opts.deterministic,
      native,
      cancelled: false,
      settled: false,
      worker: null,
      resolve: null,
      reject: null
    };
    const promise = new Promise((resolve, reject) => {
      job.resolve = resolve;
      job.reject = reject;
    });
    if (native) {
      startNative(job);
    } else if (typeof Worker === 'undefined') {
      runInline(job);
    } else {
      queue.push(job);
      pump();
    }
    // A worker that never answers (for example an outdated cached copy of
    // engine-worker.js) must not leave a game stuck forever.
    job.timer = setTimeout(() => {
      if (job.settled) return;
      if (job.native) {
        nativeJobs.delete(job.requestId);
        try { global.GambitNative.botSearchCancel(job.requestId); } catch (e) {}
      }
      if (job.worker) {
        const worker = job.worker;
        job.worker = null;
        retire(worker);
      }
      const i = queue.indexOf(job);
      if (i >= 0) queue.splice(i, 1);
      settle(job, false, new Error('Engine timeout'));
      pump();
    }, job.time + 4000);
    return {
      promise,
      cancel() { cancelJob(job); }
    };
  }

  const api = { search, onNativeEvent, nativeStrength };
  global.GambitEngine = api;
  if (global.App) global.App.engineSearch = search;
})(typeof window !== 'undefined' ? window : globalThis);
