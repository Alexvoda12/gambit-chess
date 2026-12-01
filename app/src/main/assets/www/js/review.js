/* Offline Stockfish review UI and IndexedDB storage. */
(function (global) {
  'use strict';
  const Core = global.ChessyReviewCore;
  const { GRAPH_X0, GRAPH_X1, graphPlyAt } = Core;
  const GRAPH_SPAN = GRAPH_X1 - GRAPH_X0;
  const Native = {
    available() { try { return !!(global.GambitNative && GambitNative.analysisAvailable()); } catch (e) { return false; } },
    start(x) { GambitNative.analysisStart(JSON.stringify(x)); },
    benchmark(requestId) { GambitNative.analysisBenchmark(requestId); },
    setDepth(requestId, depth) { GambitNative.analysisSetDepth(requestId, depth); },
    cancel(requestId) { try { if (global.GambitNative) GambitNative.analysisCancel(requestId); } catch (e) {} }
  };
  const DB = 'chessy-review-v1';
  const STORE = 'reviews';
  const MAX_REVIEWS = 50;
  const MAX_BYTES = 10 * 1024 * 1024;
  const PROFILE_KEY = 'chessy-engine-power-profile-v1';
  const PROFILE_ENGINE = 'sf19-light-61e7af4bb97d';
  let dbPromise = null;
  let activeJob = null;
  let reviewDataPromise = null;
  let powerProfilePromise = null;
  let activePowerProfile = null;
  let benchmarkRequestId = '';
  let benchmarkTimer = null;
  let resolvePowerProfile = null;

  function loadReviewData() {
    if (reviewDataPromise) return reviewDataPromise;
    reviewDataPromise = Promise.all([
      fetch('review-templates.json').then((r) => { if (!r.ok) throw new Error('Не удалось загрузить шаблоны'); return r.json(); }),
      fetch('opening-book.json').then((r) => { if (!r.ok) throw new Error('Не удалось загрузить дебютную книгу'); return r.json(); })
    ]).then(([templates, book]) => {
      Core.setCommentTemplates(templates);
      global.ChessyOpeningBook = book;
    }).catch((e) => {
      reviewDataPromise = null;
      throw e;
    });
    return reviewDataPromise;
  }

  function readPowerProfile() {
    try {
      const profile = JSON.parse(global.localStorage.getItem(PROFILE_KEY) || 'null');
      return profile && profile.engine === PROFILE_ENGINE && Core.PRESETS[profile.id] ? profile : null;
    } catch (e) { return null; }
  }

  function storePowerProfile(profile) {
    const stored = Object.assign({ engine: PROFILE_ENGINE, measuredAt: Date.now() }, profile);
    try { global.localStorage.setItem(PROFILE_KEY, JSON.stringify(stored)); } catch (e) {}
    return stored;
  }

  function completeBenchmark(profile, persist) {
    clearTimeout(benchmarkTimer);
    benchmarkTimer = null;
    benchmarkRequestId = '';
    if (persist) profile = storePowerProfile(profile);
    activePowerProfile = profile;
    const resolve = resolvePowerProfile;
    resolvePowerProfile = null;
    powerProfilePromise = null;
    if (resolve) resolve(profile);
  }

  function ensurePowerProfile() {
    const cached = readPowerProfile();
    if (cached) return Promise.resolve(cached);
    if (activePowerProfile) return Promise.resolve(activePowerProfile);
    if (powerProfilePromise) return powerProfilePromise;
    if (!Native.available()) {
      activePowerProfile = Object.assign({ nps: 0 }, Core.PRESETS.medium);
      return Promise.resolve(activePowerProfile);
    }

    powerProfilePromise = new Promise((resolve) => {
      resolvePowerProfile = resolve;
      benchmarkRequestId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      benchmarkTimer = setTimeout(() => {
        if (benchmarkRequestId) Native.cancel(benchmarkRequestId);
        completeBenchmark(Object.assign({ nps: 0, benchmarkFailed: true }, Core.PRESETS.medium), false);
      }, 8000);
      try { Native.benchmark(benchmarkRequestId); }
      catch (e) { completeBenchmark(Object.assign({ nps: 0, benchmarkFailed: true }, Core.PRESETS.medium), false); }
    });
    return powerProfilePromise;
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) return reject(new Error('IndexedDB недоступен'));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'gameId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Не удалось открыть хранилище'));
    });
    return dbPromise;
  }
  const deletedGames = new Set();
  const Store = {
    async get(gameId) {
      if (deletedGames.has(gameId)) return null;
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const r = tx.objectStore(STORE).get(gameId);
        r.onsuccess = () => resolve(r.result || null);
        r.onerror = () => reject(r.error);
        tx.onerror = () => reject(tx.error);
      });
    },
    async touch(gameId) {
      if (!gameId || deletedGames.has(gameId)) return;
      try {
        const db = await openDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, 'readwrite');
          const store = tx.objectStore(STORE);
          const r = store.get(gameId);
          r.onsuccess = () => {
            const review = r.result;
            if (review && !deletedGames.has(gameId)) {
              review.lastAccessedAt = Date.now();
              store.put(review);
            }
          };
          r.onerror = () => reject(r.error);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      } catch (e) { /* best effort */ }
    },
    async put(review) {
      if (review && deletedGames.has(review.gameId)) return;
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        review.lastAccessedAt = Date.now();
        tx.objectStore(STORE).put(review);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      await this.prune();
    },
    async prune() {
      const db = await openDb();
      const records = await new Promise((resolve, reject) => {
        const req = db.transaction(STORE).objectStore(STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      records.sort((a, b) => (a.lastAccessedAt || a.updatedAt || a.createdAt || 0)
        - (b.lastAccessedAt || b.updatedAt || b.createdAt || 0));
      let totalBytes = records.reduce((sum, item) => sum + JSON.stringify(item).length * 2, 0);
      const remove = [];
      while (records.length - remove.length > MAX_REVIEWS || totalBytes > MAX_BYTES) {
        const oldest = records[remove.length];
        if (!oldest) break;
        remove.push(oldest.gameId);
        totalBytes -= JSON.stringify(oldest).length * 2;
      }
      if (!remove.length) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        remove.forEach((id) => store.delete(id));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    },
    async remove(gameId) {
      try {
        const db = await openDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).delete(gameId);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      } catch (e) { console.warn('review delete', e); }
    },
    async forget(gameId) {
      deletedGames.add(gameId);
      return this.remove(gameId);
    },
    async clear() {
      try {
        const db = await openDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).clear();
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      } catch (e) { console.warn('review clear', e); }
    }
  };

  const currentReview = Core.reviewMatchesMoves;
  function escape(s) { return App.U.escapeHtml(String(s == null ? '' : s)); }
  function moveLabel(ply, san) { return Core.moveNumber(ply) + ' ' + (san || '—'); }

  class Job {
    constructor(opts) {
      Object.assign(this, opts);
      this.requestId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      this.results = new Map();
      this.cancelled = false;
      this.finished = false;
      this.timer = null;
      this.cancelTimer = null;
      this.donePromise = new Promise((resolve) => { this._resolveDone = resolve; });
    }
    async start() {
      if (!Native.available()) return this.startBrowser();
      if (activeJob && activeJob !== this) activeJob.cancel();
      activeJob = this;
      this.onProgress({ benchmarking: true, done: 0, total: 1, depth: 0, targetDepth: 0 });
      try {
        await loadReviewData();
        this.powerProfile = await ensurePowerProfile();
      } catch (e) { return this.fail(e.message || 'Не удалось определить профиль движка'); }
      if (this.cancelled) return this.finish(true);
      const preset = Core.effectivePreset(this.powerProfile.id, this.uciMoves.length);
      this.preset = preset;
      const needed = Core.requiredPositionPlys(this.positions, this.uciMoves, this.record);
      const request = { requestId: this.requestId, gameId: this.gameId, depth: preset.depth,
        movetime: preset.movetime, multipv: preset.multipv,
        positions: this.positions.filter((p) => needed.has(p.ply) && !p.terminal)
          .map((p) => ({ ply: p.ply, fen: p.fen })) };
      if (!request.positions.length) return this.finish(false);
      this.analysisStartedAt = Date.now();
      this.progress = { done: 0, total: request.positions.length, depth: 0, targetDepth: preset.depth };
      this.onProgress(this.progress);
      this.timer = setTimeout(() => {
        this.cancelled = true;
        Native.cancel(this.requestId);
        this.fail('Разбор превысил допустимое время');
      }, 180000);
      try { Native.start(request); } catch (e) { this.fail(e.message || 'Не удалось запустить Stockfish'); }
    }
    async startBrowser() {
      if (activeJob && activeJob !== this) activeJob.cancel();
      activeJob = this;
      this.engineLabel = 'Chessy JS';
      this.onProgress({ benchmarking: true, done: 0, total: 1, depth: 0, targetDepth: 0 });
      try {
        await loadReviewData();
      } catch (e) {
        return this.fail(e.message || 'Не удалось загрузить материалы разбора');
      }
      if (this.cancelled) return this.finish(true);
      const preset = Object.assign({}, Core.PRESETS.fast, { depth: 4, multipv: 1, movetime: 0 });
      this.preset = preset;
      this.powerProfile = { nps: 0 };
      const needed = Core.requiredPositionPlys(this.positions, this.uciMoves, this.record);
      const queue = this.positions.filter((p) => needed.has(p.ply) && !p.terminal);
      this.results = new Map();
      const C = global.ChessEngine;
      const Engine = C && C.Engine;
      let maxDepth = 0;
      if (!Engine) return this.fail('Разбор недоступен на этом устройстве');
      const engine = new Engine();
      // Use the shared worker pool when it exists: a browser review runs a
      // search per position, and doing that on the main thread freezes the UI.
      const search = (global.GambitEngine && typeof global.GambitEngine.search === 'function')
        ? global.GambitEngine.search
        : null;
      this.progress = { done: 0, total: queue.length, depth: 0, targetDepth: preset.depth };
      this.onProgress(this.progress);
      for (let i = 0; i < queue.length; i++) {
        if (this.cancelled) return this.finish(true);
        const pos = queue[i];
        let res = null;
        if (search) {
          const job = search(pos.fen, 2800, { deterministic: true, time: 140 });
          this.searchJob = job;
          try { res = await job.promise; } catch (e) { res = null; }
          if (this.searchJob === job) this.searchJob = null;
        } else {
          try { res = engine.findBestMove(pos.fen, 2800, { deterministic: true, time: 140 }); } catch (e) {}
        }
        let uci = res && res.uci ? res.uci : '';
        if (!uci && res && res.move && res.move.uci) uci = res.move.uci;
        if (!uci && res && res.move) {
          try { uci = new C.Chess(pos.fen).uci(res.move); } catch (e) {}
        }
        if (uci) {
          this.results.set(pos.ply, {
            ply: pos.ply,
            bestMove: uci,
            depth: Number(res.depth) || 0,
            multipv: [{ score: Number(res.score) || 0, scoreType: 'cp' }]
          });
          maxDepth = Math.max(maxDepth, Number(res.depth) || 0);
        }
        this.progress = { done: i + 1, total: queue.length, depth: maxDepth, targetDepth: preset.depth };
        this.onProgress(this.progress);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (this.cancelled) return this.finish(true);
      this.preset = Object.assign({}, preset, { depth: Math.max(1, maxDepth) });
      this.finish(false);
    }
    handle(event, payload) {
      if (this.finished) return;
      if (event === 'position') {
        this.results.set(Number(payload.ply), payload);
        if (this.results.size === 3 && Date.now() - this.analysisStartedAt > 2000) {
          this.preset.depth = Math.max(8, this.preset.depth - 2);
          Native.setDepth(this.requestId, this.preset.depth);
        }
        this.progress = Object.assign({}, this.progress, {
          done: this.results.size,
          depth: Number(payload.depth) || (this.progress && this.progress.depth) || 0,
          targetDepth: this.preset.depth
        });
        if (this.onPosition) this.onPosition(payload);
        if (this.onProgress) this.onProgress(this.progress);
      }
      else if (event === 'progress') {
        this.progress = payload;
        if (this.onProgress) this.onProgress(payload);
      }
      else if (event === 'error') this.fail(typeof payload === 'string' ? payload : (payload && payload.message) || 'Ошибка движка');
      else if (event === 'done') this.finish(!!(payload && payload.cancelled) || this.cancelled);
    }
    cancel() {
      if (this.finished || this.cancelled) return;
      this.cancelled = true;
      if (this.searchJob) {
        try { this.searchJob.cancel(); } catch (e) {}
        this.searchJob = null;
      }
      Native.cancel(this.requestId);
      clearTimeout(this.cancelTimer);
      this.cancelTimer = setTimeout(() => { if (!this.finished) this.finish(true); }, 1800);
    }
    finish(wasCancelled) {
      if (this.finished) return;
      this.finished = true;
      clearTimeout(this.timer);
      clearTimeout(this.cancelTimer);
      if (activeJob === this) activeJob = null;
      if (wasCancelled) {
        if (this._resolveDone) this._resolveDone(null);
        if (this.onDone) this.onDone(null, true);
        return;
      }
      if (!this.preset || !this.powerProfile) {
        if (this._resolveDone) this._resolveDone(null);
        if (this.onError) this.onError('Разбор не завершён');
        return;
      }
      let review;
      try {
        review = Core.computeReview({ gameId: this.gameId, record: this.record, positions: this.positions,
          uciMoves: this.uciMoves, resultsByPly: this.results, preset: this.preset.id,
          depth: this.preset.depth, multipv: this.preset.multipv,
          movetime: this.preset.movetime, powerNps: this.powerProfile.nps,
          engine: this.engineLabel || undefined });
      } catch (e) {
        if (this._resolveDone) this._resolveDone(null);
        if (this.onError) this.onError(e && e.message ? e.message : 'Разбор не завершён');
        return;
      }
      Store.put(review).catch((e) => console.warn('review save', e));
      if (this._resolveDone) this._resolveDone(review);
      if (this.onDone) this.onDone(review, false);
    }
    fail(message) {
      if (this.finished) return;
      this.finished = true;
      clearTimeout(this.timer);
      clearTimeout(this.cancelTimer);
      if (activeJob === this) activeJob = null;
      if (this._resolveDone) this._resolveDone(null);
      if (this.onError) this.onError(message);
    }
  }

  function makeController(opts) {
    const moves = opts.uciMoves || [];
    const allPositions = opts.positions || [];
    const hasUi = !opts.headless;
    const c = {
      gameId: opts.gameId,
      review: null, job: null, stale: false, running: false, progress: null,
      evalAt(ply) { return this.review && this.review.positions[ply]; },
      bestMoveAt(ply) {
        const p = this.evalAt(ply); if (!p || !p.bestMove) return null;
        const bestArrowColor = global.App && global.App.arrowColor ? global.App.arrowColor('best') : '#81b64c';
        return { from: p.bestMove.slice(0, 2), to: p.bestMove.slice(2, 4), color: bestArrowColor };
      },
      moveAt(ply) { return this.review && ply > 0 ? this.review.moves[ply - 1] || null : null; },
      commentAt(ply) { return this.review && ply > 0 && this.review.moves[ply - 1] ? this.review.moves[ply - 1].comment : ''; },
      nextMarkedPly(fromPly) {
        if (!this.review || this.stale) return null;
        const list = this.review.moves || [];
        const mode = this.review.mode;
        const playerColor = this.review.playerColor;
        for (const m of list) {
          if (!m || m.ply <= fromPly) continue;
          if (mode === 'bot' && m.color !== playerColor) continue;
          if (!m.reviewed || !m.category) continue;
          return m.ply;
        }
        return null;
      },
      refresh() {
        if (hasUi) { renderSummary(); renderGraph(); renderKey(); decorate(); }
        if (opts.update) opts.update();
      },
      start() {
        if (this.running) return;
        if (opts.shouldStart && !opts.shouldStart()) {
          if (opts.onProgress) opts.onProgress(null);
          if (opts.onError) opts.onError('Разбор отменён');
          return;
        }
        this.running = true; this.review = null; this.stale = false;
        this.progress = { benchmarking: true, done: 0, total: 1, depth: 0, targetDepth: 0 };
        renderSummary();
        if (opts.update) opts.update();
        try {
          const job = new Job({ gameId: opts.gameId, record: opts.record, positions: allPositions,
            uciMoves: moves,
            onProgress: (p) => {
              c.progress = p;
              renderSummary();
              if (opts.update) opts.update();
              if (opts.onProgress) opts.onProgress(p);
            },
            onPosition: () => { renderSummary(); renderGraph(); },
            onDone: (r, cancelled) => {
              c.running = false; c.job = null; c.progress = null;
              if (!cancelled) c.review = r;
              renderSummary(); renderGraph(); renderKey(); decorate();
              if (opts.update) opts.update();
              if (opts.onProgress) opts.onProgress(null);
              if (opts.onDone) opts.onDone(cancelled ? null : r, cancelled);
            },
            onError: (m) => {
              c.running = false; c.job = null; c.progress = null;
              renderError(m);
              if (opts.update) opts.update();
              if (opts.onProgress) opts.onProgress(null);
              if (opts.onError) opts.onError(m);
            }
          });
          this.job = job;
          job.start().catch((e) => {
            if (c.job !== job) return;
            c.running = false; c.job = null; c.progress = null;
            const message = e && e.message ? e.message : 'Не удалось запустить разбор';
            renderError(message);
            if (opts.update) opts.update();
            if (opts.onProgress) opts.onProgress(null);
            if (opts.onError) opts.onError(message);
          });
        } catch (e) {
          this.running = false; this.job = null; this.progress = null;
          const message = e && e.message ? e.message : 'Не удалось запустить разбор';
          renderError(message);
          if (opts.update) opts.update();
          if (opts.onProgress) opts.onProgress(null);
          if (opts.onError) opts.onError(message);
        }
      },
      cancel() {
        if (this.job) this.job.cancel();
        else if (this.running) {
          this.running = false; this.progress = null;
          renderSummary();
          if (opts.update) opts.update();
          if (opts.onProgress) opts.onProgress(null);
        }
      },
      cursor(ply) {
        if (!hasUi) return;
        const el = root('reviewGraph'); if (!el) return;
        const svg = el.querySelector('svg'); if (!svg) return;
        const total = Math.max(1, Number(svg.dataset.total) || 1);
        const x = 8 + (Math.max(0, Math.min(total, Number(ply) || 0)) / total) * 304;
        const line = svg.querySelector('.review-cursor');
        if (line) { line.setAttribute('x1', x); line.setAttribute('x2', x); }
      }
    };
    function root(id) { return document.getElementById(id); }
    function renderSummary() {
      if (!hasUi) return;
      const el = root('reviewSummary'); if (!el) return;
      if (c.running) {
        const p = c.progress || { benchmarking: true, done: 0, total: 1, depth: 0, targetDepth: 0 };
        const total = Math.max(1, Number(p.total) || 1);
        const done = Math.max(0, Math.min(total, Number(p.done) || 0));
        const pct = p.benchmarking ? 0 : Math.round(done / total * 100);
        const depth = p.benchmarking
          ? 'Замер скорости движка'
          : (p.depth ? `Глубина ${p.depth}${p.targetDepth && p.targetDepth > p.depth ? ' / ' + p.targetDepth : ''}` : 'Подготовка');
        el.innerHTML = `<div class="review-card review-running">
          <div class="review-title">${p.benchmarking ? 'Подбор профиля' : 'Разбор партии'}</div>
          <div class="review-muted">${p.benchmarking
            ? 'Проверяем скорость Stockfish на этом устройстве…'
            : `${done} из ${total} позиций · ${pct}% · ${depth}`}</div>
          <div class="review-progress${p.benchmarking ? ' indeterminate' : ''}"><i style="width:${pct}%"></i></div>
          <div class="review-progress-foot"><span>${p.benchmarking ? 'Это займёт пару секунд' : 'Можно листать партию во время разбора'}</span><button class="review-cancel" type="button" data-review-action="cancel">Отмена</button></div>
        </div>`;
      } else if (c.review) {
        const a = c.review.accuracy || {};
        const colors = c.review.mode === 'bot' ? [c.review.playerColor || 'w'] : ['w', 'b'];
        const counts = colors.map((color) => Object.keys(c.review.counts[color] || {}).map((k) => {
          const cat = Core.CATEGORIES[k];
          return cat ? `<span class="review-count ${k}">${global.App.reviewIcon(k, cat.short, 11, 'review-glyph')} ${c.review.counts[color][k]}</span>` : '';
        }).join('')).join('');
        const accuracy = colors.map((color) => `<span>${color === 'w' ? 'Белые' : 'Чёрные'}<b>${a[color] == null ? '—' : a[color] + '%'}</b></span>`).join('');
        const stale = c.stale && !c.review.incomplete ? '<div class="review-stale">Партия изменилась после разбора — пересчитайте.</div>' : '';
        const incomplete = c.review.incomplete ? '<div class="review-stale">Часть позиций не удалось проанализировать. Пересчитайте разбор.</div>' : '';
        const preset = Core.PRESETS[c.review.preset] || Core.PRESETS.medium;
        const npsText = c.review.powerNps ? ` · ${Math.round(c.review.powerNps / 1000)} тыс. узл/с` : '';
        el.innerHTML = `<div class="review-card">
          <div class="review-title-row"><div class="review-title">Разбор партии</div><span class="review-pill">${escape(preset.label)}</span></div>
          <div class="review-muted">Глубина ${c.review.depth} · MultiPV ${c.review.multipv || preset.multipv || 3}${npsText}</div>
          <div class="review-accuracy">${accuracy}</div>
          <div class="review-counts">${counts || '<span class="review-muted">Нет классифицированных ходов</span>'}</div>
          ${stale}${incomplete}
          <div class="review-actions"><button class="btn btn-secondary btn-sm" data-review-action="rerun">Пересчитать</button><button class="btn btn-secondary btn-sm" data-review-action="delete">Удалить</button></div>
        </div>`;
      } else {
        const profile = readPowerProfile() || activePowerProfile;
        const profileText = profile
          ? `Профиль: ${escape((Core.PRESETS[profile.id] || Core.PRESETS.medium).label)} · ${Math.round(profile.nps / 1000)} тыс. узл/с`
          : 'Профиль мощности будет определён автоматически';
        el.innerHTML = `<div class="review-card">
          <div class="review-title">Разбор партии</div>
          <div class="review-muted">${profileText}. Stockfish проверит ваши ходы и объяснит ошибки.</div>
          <button class="btn btn-primary btn-sm" data-review-action="start">Разобрать партию</button>
        </div>`;
      }
      el.querySelectorAll('[data-review-action]').forEach((b) => b.onclick = () => {
        if (b.dataset.reviewAction === 'cancel') c.cancel();
        else if (b.dataset.reviewAction === 'delete') {
          Store.remove(opts.gameId).then(() => {
            c.review = null; c.stale = false; c.progress = null;
            c.render();
          });
        } else c.start();
      });
      if (c.review && !c._initialReviewScroll) {
        c._initialReviewScroll = true;
        const body = el.closest('.screen-body');
        if (body) requestAnimationFrame(() => {
          if (body.scrollTop < 30) body.scrollTop = 0;
        });
      }
    }
    function renderError(message) {
      if (!hasUi) return;
      const el = root('reviewSummary'); if (!el) return;
      el.innerHTML = `<div class="review-card"><div class="review-title">Разбор недоступен</div><div class="review-muted">${escape(message)}</div><button class="btn btn-secondary btn-sm" data-review-action="start">Повторить</button></div>`;
      const b = el.querySelector('[data-review-action]'); if (b) b.onclick = () => c.start();
    }
    function renderGraph() {
      if (!hasUi) return;
      const el = root('reviewGraph'); if (!el) return;
      const review = c.review;
      if (!review) { el.innerHTML = ''; return; }
      const ps = review.positions || []; const total = Math.max(1, ps.length - 1);
      const points = ps.map((p, i) => {
        let ep = p.epWhite;
        if (p.missing || ep == null) {
          let left = i - 1, right = i + 1;
          while (left >= 0 && (ps[left].missing || ps[left].epWhite == null)) left--;
          while (right < ps.length && (ps[right].missing || ps[right].epWhite == null)) right++;
          if (left >= 0 && right < ps.length) ep = ps[left].epWhite + (ps[right].epWhite - ps[left].epWhite) * (i - left) / (right - left);
          else if (left >= 0) ep = ps[left].epWhite;
          else if (right < ps.length) ep = ps[right].epWhite;
          else ep = .5;
        }
        return `${GRAPH_X0 + i / total * GRAPH_SPAN},${88 - Math.max(0, Math.min(1, ep)) * 80}`;
      }).join(' ');
      const x = GRAPH_X0 + (Math.max(0, Math.min(total, opts.getPly())) / total) * GRAPH_SPAN;
      el.innerHTML = `<div class="review-graph-card">
        <div class="review-graph-title">Оценка по ходу партии</div>
        <svg viewBox="0 0 320 96" preserveAspectRatio="none" role="img" aria-label="График оценки" data-total="${total}">
          <line class="review-grid" x1="${GRAPH_X0}" x2="${GRAPH_X1}" y1="8" y2="8"/>
          <line class="review-grid" x1="${GRAPH_X0}" x2="${GRAPH_X1}" y1="48" y2="48"/>
          <line class="review-grid" x1="${GRAPH_X0}" x2="${GRAPH_X1}" y1="88" y2="88"/>
          <polyline points="${points}"/>
          <line class="review-cursor" x1="${x}" x2="${x}" y1="6" y2="90"/>
        </svg>
        <div class="review-graph-axis"><span>1</span><span>${Math.ceil(total / 2)}</span><span>${total}</span></div>
      </div>`;
      const svg = el.querySelector('svg');
      if (svg) {
        // Tap seeks to a move; a swipe must remain a page-scroll gesture.
        // Do not seek on pointerdown: the browser needs the gesture to scroll
        // the review screen, and a drag across the chart is not a tap.
        let tap = null;
        svg.addEventListener('pointerdown', (ev) => {
          if (ev.button !== undefined && ev.button !== 0) return;
          tap = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false };
        });
        svg.addEventListener('pointermove', (ev) => {
          if (!tap || ev.pointerId !== tap.id || tap.moved) return;
          if (Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) > 12) tap.moved = true;
        });
        svg.addEventListener('pointerup', (ev) => {
          if (!tap || ev.pointerId !== tap.id) return;
          const t = tap;
          tap = null;
          if (t.moved) return;
          const r = svg.getBoundingClientRect();
          if (!r.width) return;
          // Map through the viewBox so a tap on the plot's left/right edge
          // lands on ply 0 / ply total instead of drifting past the curve.
          opts.goTo(graphPlyAt(ev.clientX, r.left, r.width, total));
        });
        svg.addEventListener('pointercancel', () => { tap = null; });
      }
    }
    function renderKey() {
      if (!hasUi) return;
      const el = root('reviewKey'); if (!el || !c.review) { if (el) el.innerHTML = ''; return; }
      const k = c.review.keyMoments || {}; const list = [].concat(k.errors || [], k.best || []);
      el.innerHTML = `<div class="review-card review-key-card"><div class="review-title">Ключевые моменты</div>${list.length ? list.map((m) => {
        const cat = Core.CATEGORIES[m.category];
        const label = m.categoryLabel || (cat && cat.label) || '';
        return `<button class="review-key-row" data-review-ply="${m.ply}"><span class="review-badge ${m.category}">${global.App.reviewIcon(m.category, m.categoryShort, 10, 'review-glyph')}</span><span><b>${escape(moveLabel(m.ply, m.san))}</b><small>${escape(m.comment || label)}</small></span></button>`;
      }).join('') : '<div class="review-muted">Крупных ошибок и переломных ходов не найдено.</div>'}</div>`;
      el.querySelectorAll('[data-review-ply]').forEach((b) => b.onclick = () => opts.goTo(Number(b.dataset.reviewPly)));
    }
    function decorate() {
      if (!opts.screen || !opts.screen.el) return;
      opts.screen.el.querySelectorAll('[data-act="analysis-goto"]').forEach((b) => {
        const m = c.review && c.review.moves[Number(b.dataset.ply) - 1];
        let badge = b.querySelector('.review-badge');
        if (!m || !m.reviewed || !m.category) { if (badge) badge.remove(); b.title = ''; return; }
        if (!badge) { badge = document.createElement('span'); badge.className = 'review-badge'; b.appendChild(badge); }
        badge.className = 'review-badge ' + m.category;
        badge.innerHTML = global.App.reviewIcon(m.category, m.categoryShort, 10, 'review-glyph');
        b.title = m.comment || (Core.CATEGORIES[m.category] && Core.CATEGORIES[m.category].label) || '';
      });
    }
    c.render = () => { if (hasUi) { renderSummary(); renderGraph(); renderKey(); decorate(); } };
    c.decorate = decorate;
    Store.get(opts.gameId).then((old) => {
      if (old) {
        c.review = old;
        c.stale = !currentReview(old, moves);
        Store.touch(opts.gameId);
        if (opts.auto && c.stale) c.start();
        else c.refresh();
      } else if (opts.auto) c.start();
      else c.render();
    }).catch(() => { if (opts.auto) c.start(); else c.render(); });
    return c;
  }

  function cancelActiveForGame(id) {
    if (!activeJob || activeJob.gameId !== id) return false;
    activeJob.cancel();
    return true;
  }

  function startAutoAnalysis(record, options) {
    const built = Core.buildPositions(record.moves);
    const isCancelled = options && options.isCancelled;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
      try {
        makeController({
          gameId: record.id, record, moves: record.moves, uciMoves: built.uciMoves,
          positions: built.positions, auto: true, headless: true,
          shouldStart: isCancelled ? () => !isCancelled() : null,
          getPly: () => 0, goTo: () => {}, update: () => {},
          onProgress: options && options.onProgress,
          onDone: (r) => {
            const usable = r && currentReview(r, record.moves) ? r : null;
            if (usable) {
              const cur = global.ChessyReview && global.ChessyReview._current;
              if (cur && cur.gameId === record.id && !cur.running) {
                cur.review = usable;
                cur.stale = false;
                if (cur.refresh) cur.refresh();
              }
              const refreshHomeReviews = () => {
                try { if (global.App && global.App.hydrateSavedGameReviews) global.App.hydrateSavedGameReviews(true); } catch (e) {}
              };
              setTimeout(refreshHomeReviews, 350);
              setTimeout(refreshHomeReviews, 1000);
            }
            finish(usable);
          },
          onError: () => finish(null)
        }).start();
      } catch (e) { finish(null); }
    });
  }

  global.ChessyReview = {
    attach: makeController,
    deleteForGame: (id) => { cancelActiveForGame(id); return Store.forget(id); },
    cancelForGame: cancelActiveForGame,
    cancelActive() {
      if (!activeJob) return false;
      activeJob.cancel();
      return true;
    },
    clearAll() {
      if (activeJob) activeJob.cancel();
      return Store.clear();
    },
    isAnalyzing() { return !!activeJob; },
    isCurrentReview: currentReview,
    autoAnalyze(record, options) {
      if (!record || !record.id || !record.moves || !record.moves.length) return Promise.resolve(null);
      const isCancelled = options && options.isCancelled;
      const cancelled = () => !!(isCancelled && isCancelled());
      return Store.get(record.id).then((old) => {
        if (cancelled()) return null;
        if (currentReview(old, record.moves)) {
          Store.touch(record.id);
          return old;
        }
        const job = activeJob;
        if (job && !job.finished && !job.cancelled && job.gameId === record.id && job.donePromise) {
          return job.donePromise.then((r) => {
            if (cancelled()) return null;
            if (currentReview(r, record.moves)) return r;
            return startAutoAnalysis(record, options);
          });
        }
        if (job && !job.finished) job.cancel();
        return startAutoAnalysis(record, options);
      }).catch(() => null);
    },
    onNativeEvent(raw) {
      let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
      if (benchmarkRequestId && msg.requestId === benchmarkRequestId) {
        if (msg.event === 'benchmark') {
          const nps = Number(msg.payload && msg.payload.nps);
          if (Number.isFinite(nps) && nps > 0) completeBenchmark(Core.profileForNps(nps), true);
          else completeBenchmark(Object.assign({ nps: 0, benchmarkFailed: true }, Core.PRESETS.medium), false);
        } else if (msg.event === 'benchmarkError') {
          completeBenchmark(Object.assign({ nps: 0, benchmarkFailed: true }, Core.PRESETS.medium), false);
        }
        return;
      }
      if (activeJob && msg.requestId === activeJob.requestId) activeJob.handle(msg.event, msg.payload);
    },
    powerProfile: readPowerProfile,
    ensurePowerProfile,
    _store: Store,
    _active: () => activeJob
  };
  if (global.App) global.App.ChessyReview = global.ChessyReview;
  ensurePowerProfile().catch((e) => console.warn('engine benchmark', e));
})(window);
