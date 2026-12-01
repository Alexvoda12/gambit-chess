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
  let seq = 0;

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
    const job = {
      id: ++seq,
      fen: String(fen),
      rating: Number(rating) || 1200,
      time: Math.max(50, Number(opts.time) || 500),
      deterministic: !!opts.deterministic,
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
    if (typeof Worker === 'undefined') {
      runInline(job);
    } else {
      queue.push(job);
      pump();
    }
    // A worker that never answers (for example an outdated cached copy of
    // engine-worker.js) must not leave a game stuck forever.
    job.timer = setTimeout(() => {
      if (job.settled) return;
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

  const api = { search };
  global.GambitEngine = api;
  if (global.App) global.App.engineSearch = search;
})(typeof window !== 'undefined' ? window : globalThis);
