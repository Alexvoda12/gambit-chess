/* Gambit Chess — Google Play services Wear OS Data Layer sync. */
(function (global) {
  'use strict';

  const App = global.App;
  const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;
  const RESULT = new Set(['1-0', '0-1', '1/2-1/2', '*']);
  const STATUS = {
    connected: 'телефон',
    disconnected: 'нет связи',
    syncing: 'обмен…',
    unavailable: 'нет Play Services'
  };
  const state = {
    started: false,
    status: 'disconnected',
    lastSync: 0,
    applying: false,
    pushTimer: 0
  };

  function bridge() {
    try { return global.GambitNative || null; } catch (e) { return null; }
  }

  function statusLabel() {
    return STATUS[state.status] || 'нет связи';
  }

  function renderStatus() {
    const label = statusLabel();
    document.querySelectorAll('[data-wear-sync-status]').forEach((el) => {
      el.textContent = label;
    });
  }

  function nativeStatus(status) {
    if (!STATUS[status]) return;
    state.status = status;
    renderStatus();
  }

  function push(immediate) {
    if (!state.started || state.applying || !App.state) return;
    const native = bridge();
    if (!native || !native.wearSyncPush) return;
    if (state.pushTimer) clearTimeout(state.pushTimer);
    const send = () => {
      state.pushTimer = 0;
      try { native.wearSyncPush(JSON.stringify(App.state)); } catch (e) {}
    };
    if (immediate) send();
    else state.pushTimer = setTimeout(send, 650);
  }

  function syncNow() {
    const native = bridge();
    if (!native || !native.wearSyncNow) {
      App.toast('Синхронизация доступна только в Android');
      return;
    }
    state.status = 'syncing';
    renderStatus();
    try { native.wearSyncNow(); } catch (e) {
      state.status = 'disconnected';
      renderStatus();
    }
  }

  function start() {
    if (state.started || !App.state) return;
    state.started = true;
    const native = bridge();
    if (!native || !native.wearSyncStart) {
      state.status = 'unavailable';
      renderStatus();
      return;
    }
    try {
      const saved = native.wearSyncStatus && native.wearSyncStatus();
      if (saved && STATUS[saved]) state.status = saved;
      native.wearSyncStart();
      push(true);
    } catch (e) {
      state.status = 'unavailable';
    }
    renderStatus();
  }

  function number(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function applyWatchSettings(watch) {
    if (!watch || typeof watch !== 'object') return false;
    const s = App.state;
    if (!s || !s.prefs || !s.settings) return false;
    const dirty = new Set(Array.isArray(watch.dirty) ? watch.dirty : []);
    if (!dirty.size) return false;
    const wants = (key) => dirty.has(key);
    let changed = false;
    const bot = App.D && App.D.BOTS
      ? App.D.BOTS.find((item) => item.id === watch.botId)
      : null;
    if (bot && wants('botId')) {
      if (s.prefs.botId !== bot.id) { s.prefs.botId = bot.id; changed = true; }
      const rating = bot.isProcessor ? number(watch.processorRating, s.prefs.processorRating) : bot.rating;
      if (s.prefs.botRating !== rating) { s.prefs.botRating = rating; changed = true; }
    }
    if (wants('processorRating')) {
      const processor = number(watch.processorRating, NaN);
      if (Number.isFinite(processor)) {
        const rating = Math.max(600, Math.min(2800, Math.round(processor / 100) * 100));
        if (s.prefs.processorRating !== rating) { s.prefs.processorRating = rating; changed = true; }
        if (s.prefs.botId === 'processor' && s.prefs.botRating !== rating) {
          s.prefs.botRating = rating;
          changed = true;
        }
      }
    }
    if (wants('color') && (watch.color === 'w' || watch.color === 'b')) {
      if (s.prefs.color !== watch.color) { s.prefs.color = watch.color; changed = true; }
    }
    const boolKeys = { haptics: 'haptics', coords: 'coords', showLegal: 'showLegal' };
    for (const [key, setting] of Object.entries(boolKeys)) {
      if (wants(key) && typeof watch[key] === 'boolean' && s.settings[setting] !== watch[key]) {
        s.settings[setting] = watch[key];
        changed = true;
      }
    }
    const appTheme = { GAMBIT: 'warm', MIDNIGHT: 'dark', CLASSIC: 'light' }[watch.appTheme];
    if (wants('theme') && appTheme && s.settings.appTheme !== appTheme) {
      s.settings.appTheme = appTheme;
      changed = true;
    }
    if (wants('pieces') && watch.pieceSet) {
      const pieceSet = watch.pieceSet === 'classic' || watch.pieceSet === 'day' ? 'classic' : 'minimal';
      if (s.settings.pieceSet !== pieceSet) {
        s.settings.pieceSet = pieceSet;
        changed = true;
      }
    }
    return changed;
  }

  function hasRating(record) {
    if (!record || record.unrated) return true;
    if (record.ratingMerged) return true;
    const old = Number(record.oldRating);
    const delta = Number(record.ratingDelta);
    return record.oldRating != null && record.ratingDelta != null
      && Number.isFinite(old) && Number.isFinite(delta);
  }

  function ratingForWatchGame(record) {
    const stats = App.state.stats;
    if (!stats || record.status !== 'finished' || record.result === '*') return;
    if (hasRating(record)) return;
    const botRating = number(record.botRating, 1200);
    const old = number(stats.rating, 1200);
    const expected = 1 / (1 + Math.pow(10, (botRating - old) / 400));
    let score = 0.5;
    if (record.result === '1-0') score = record.playerColor === 'w' ? 1 : 0;
    else if (record.result === '0-1') score = record.playerColor === 'w' ? 0 : 1;
    let delta = Math.round(24 * (score - expected));
    if (score === 1) delta = Math.max(2, delta);
    else if (score === 0) delta = Math.min(-2, delta);
    else delta = Math.max(-3, Math.min(3, delta));
    stats.rating = Math.max(400, old + delta);
    stats.games = Math.max(0, Math.round(number(stats.games, 0))) + 1;
    if (score === 1) stats.wins = Math.max(0, Math.round(number(stats.wins, 0))) + 1;
    else if (score === 0) stats.losses = Math.max(0, Math.round(number(stats.losses, 0))) + 1;
    else stats.draws = Math.max(0, Math.round(number(stats.draws, 0))) + 1;
    stats.history = Array.isArray(stats.history) ? stats.history : [];
    stats.history.push({
      gameId: record.id,
      t: Date.now(),
      rating: stats.rating,
      delta: stats.rating - old,
      res: score === 1 ? 'win' : score === 0 ? 'loss' : 'draw',
      opp: record.botName || 'Часы',
      oppRating: botRating,
      source: 'watch'
    });
    if (stats.history.length > 120) stats.history = stats.history.slice(-120);
    App.syncRatingSnapshot();
    record.oldRating = old;
    record.ratingDelta = stats.rating - old;
    record.ratingMerged = true;
  }

  function mergeWatchGame(game) {
    if (!game || typeof game !== 'object' || !Array.isArray(game.moves)) return false;
    const moves = game.moves
      .filter((move) => typeof move === 'string' && UCI.test(move))
      .map((move) => move.toLowerCase());
    if (!moves.length) return false;
    const id = typeof game.id === 'string' && game.id.trim()
      ? game.id.trim() : ('watch-' + number(game.startedAt, Date.now()));
    const existing = App.findGame(id);
    if (existing && (existing.moves || []).length > moves.length) return false;
    const result = RESULT.has(game.result) ? game.result : '*';
    const status = game.status === 'finished' ? 'finished' : 'open';
    if (existing && status === 'finished' && result !== '*'
      && (existing.moves || []).length === moves.length && !hasRating(existing)) {
      ratingForWatchGame(existing);
      App.saveGameRecord(existing);
      return true;
    }
    if (existing && (existing.moves || []).length === moves.length) return false;
    const bot = App.D && App.D.BOTS
      ? App.D.BOTS.find((item) => item.id === game.botId)
      : null;
    const botRating = number(game.botRating, bot ? bot.rating : 1200);
    const playerColor = game.playerColor === 'b' ? 'b' : 'w';
    const now = Date.now();
    const record = {
      v: 1,
      id,
      mode: 'bot',
      bot: botRating,
      botId: bot ? bot.id : (typeof game.botId === 'string' ? game.botId : 'sofia'),
      botRating,
      botName: bot ? bot.name : (typeof game.botName === 'string' ? game.botName : 'Часы'),
      botCountry: bot ? bot.country : null,
      botAvatar: bot ? bot.avatar : null,
      botProcessor: !!(bot && bot.isProcessor),
      playerColor,
      orientation: playerColor,
      playerName: App.state.profile.name,
      timeId: App.state.prefs.timeControl,
      clocks: null,
      clockStarted: false,
      moves,
      status,
      result,
      resultText: typeof game.resultText === 'string' ? game.resultText : '',
      reason: typeof game.reason === 'string' ? game.reason : '',
      startedAt: number(game.startedAt, now),
      updatedAt: number(game.updatedAt, now),
      finishedAt: status === 'finished' ? number(game.finishedAt, now) : null,
      source: 'watch',
      unrated: false
    };
    ratingForWatchGame(record);
    App.saveGameRecord(record);
    return true;
  }

  function applyWatch(raw) {
    if (!raw) return;
    let data;
    try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; }
    catch (e) { return; }
    if (!data || typeof data !== 'object' || !App.state) return;
    state.applying = true;
    let changed = false;
    try {
      changed = applyWatchSettings(data.settings) || changed;
      changed = mergeWatchGame(data.game) || changed;
      if (changed) {
        App.save();
        if (App.applyAppTheme) App.applyAppTheme();
        if (App.refreshOpenBoards) App.refreshOpenBoards();
      }
    } finally {
      state.applying = false;
    }
    state.lastSync = Date.now();
    state.status = 'connected';
    renderStatus();
  }

  // App.save is the single point where games, settings and profile are
  // persisted. Mirror that state to the watch after every successful save.
  if (App && typeof App.save === 'function') {
    const originalSave = App.save;
    App.save = function () {
      const ok = originalSave.apply(App, arguments);
      if (ok) push(false);
      return ok;
    };
  }
  if (App && typeof App.init === 'function') {
    const originalInit = App.init;
    App.init = function () {
      originalInit.apply(App, arguments);
      start();
    };
  }

  global.GambitSync = {
    start,
    push,
    syncNow,
    applyWatch,
    nativeStatus,
    statusLabel,
    renderStatus,
    state
  };

  if (App && App.ui && App.ui.booted) start();
})(window);
