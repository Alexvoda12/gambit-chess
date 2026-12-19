/* Gambit Chess — app shell, navigation, tabs, settings. */
(function (global) {
  'use strict';
  const App = {
    KEY: 'gambit_state_v2',
    version: '1.3.31',
    U: global.GambitUI,
    D: global.GambitData,
    C: global.ChessEngine,
    Board: global.GambitBoard,
    sound: global.GambitSound,
    state: null,
    _routeApplying: false,
    ui: { tab: 'home', screens: [], layers: [], game: null, booted: false, botPickerDraft: null, homeStamp: 0 }
  };
  global.App = App;
  App.perf = global.GambitPerf ? global.GambitPerf.state : { low: false, source: 'none' };

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = App.U.escapeHtml;

  // Rating and its history are kept independently from the game archive.
  // The archive can be incomplete after migrating an old install, so it must
  // never be used as the only source of truth for the current rating.
  function ratingSnapshot(stats) {
    const st = stats || {};
    const num = (value, fallback) => {
      if (value == null || value === '') return fallback;
      const n = Number(value);
      return Number.isFinite(n) ? n : fallback;
    };
    return {
      rating: num(st.rating, 1200),
      games: Math.max(0, Math.round(num(st.games, 0))),
      wins: Math.max(0, Math.round(num(st.wins, 0))),
      draws: Math.max(0, Math.round(num(st.draws, 0))),
      losses: Math.max(0, Math.round(num(st.losses, 0))),
      history: Array.isArray(st.history) ? st.history.slice(-120).map((h) => Object.assign({}, h)) : [],
      updatedAt: Date.now()
    };
  }

  function defaults() {
    const now = Date.now();
    return {
      version: 2,
      savedAt: 0,
      profile: { name: 'Игрок', avatar: 0, country: 'RU', joined: now },
      settings: { sound: true, haptics: true, coords: true, showLegal: true, autoFlipLocal: true, notifications: true, analysisBestArrows: true, analysisThreatArrows: true, theme: 'green', pieceSet: 'minimal', appTheme: 'warm', animate: true, confetti: true, reviewPreset: 'balanced' },
      stats: {
        rating: 1200, games: 0, wins: 0, draws: 0, losses: 0, history: [],
        ratingSnapshot: { rating: 1200, games: 0, wins: 0, draws: 0, losses: 0, history: [], updatedAt: now },
        ratingArchiveComplete: true,
        puzzleRating: 1000, puzzlesSolved: 0, puzzleAttempts: 0, streak: 0, bestStreak: 0, lastSolve: null,
        lessons: {}, lessonGates: {}, puzzleDone: {}, totalMoveTime: 0
      },
      prefs: { botId: 'sofia', botRating: 1200, processorRating: 1200, timeControl: '5+0', color: 'random' },
      crowns: {},
      games: [],
      savedGame: null,
      daily: { key: null, done: false },
      lastPgn: '',
      lastGame: null
    };
  }

  function newGameId() {
    return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function deepMerge(base, extra) {
    if (!extra || typeof extra !== 'object') return base;
    for (const k of Object.keys(extra)) {
      if (extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k]) && base[k] && typeof base[k] === 'object') {
        deepMerge(base[k], extra[k]);
      } else if (extra[k] !== undefined) {
        base[k] = extra[k];
      }
    }
    return base;
  }

  const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;
  const GAME_RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);
  const SAVE_BACKUP_KEY = App.KEY + '_backup';

  function normalizeTimeId(value) {
    const id = typeof value === 'string' ? value.trim() : '';
    const list = App.D && Array.isArray(App.D.TIME_CONTROLS) ? App.D.TIME_CONTROLS : [];
    return list.some((t) => t && t.id === id) ? id : '5+0';
  }

  function normalizeGameRecord(raw, seenIds) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const rec = Object.assign({}, raw);
    let id = rec.id;
    if (typeof id === 'number' && Number.isFinite(id)) id = String(id);
    else if (typeof id !== 'string') id = '';
    id = id.trim();
    if (!id || (seenIds && seenIds.has(id))) id = newGameId();
    if (seenIds) seenIds.add(id);
    rec.id = id;
    rec.v = 1;
    const mode = typeof rec.mode === 'string' ? rec.mode.trim().toLowerCase() : '';
    rec.mode = mode === 'local' ? 'local' : 'bot';
    rec.moves = (Array.isArray(rec.moves) ? rec.moves : [])
      .filter((m) => typeof m === 'string' && UCI_MOVE_RE.test(m))
      .map((m) => m.toLowerCase());
    rec.status = typeof rec.status === 'string' && rec.status.trim().toLowerCase() === 'finished' ? 'finished' : 'open';
    rec.result = GAME_RESULTS.has(rec.result) ? rec.result : '*';
    rec.startedAt = Number(rec.startedAt) || Number(rec.savedAt) || Number(rec.updatedAt) || Date.now();
    rec.updatedAt = Number(rec.updatedAt) || Number(rec.savedAt) || rec.startedAt;
    const color = typeof rec.playerColor === 'string' ? rec.playerColor.trim().toLowerCase() : '';
    rec.playerColor = color === 'b' ? 'b' : 'w';
    rec.orientation = rec.orientation === 'w' || rec.orientation === 'b' ? rec.orientation : null;
    rec.timeId = normalizeTimeId(rec.timeId);
    rec.unrated = !!rec.unrated;
    if (rec.sourceId != null) {
      rec.sourceId = (typeof rec.sourceId === 'string' || typeof rec.sourceId === 'number')
        ? String(rec.sourceId) : null;
    }
    if (rec.branchPly != null) {
      const n = Number(rec.branchPly);
      rec.branchPly = Number.isFinite(n) ? n : null;
    }
    if (rec.finishedAt != null) {
      const n = Number(rec.finishedAt);
      rec.finishedAt = Number.isFinite(n) ? n : null;
    }
    if (rec.botRating != null) {
      const n = Number(rec.botRating);
      rec.botRating = Number.isFinite(n) ? n : null;
    }
    return rec;
  }

  App.isValidUciMove = function (move) {
    return typeof move === 'string' && UCI_MOVE_RE.test(move);
  };
  App.normalizeTimeId = normalizeTimeId;
  App.normalizeGameRecord = normalizeGameRecord;

  /* ---------------- LESSON COURSE: PROGRESS, UNLOCKS AND BOT GATES ---------------- */

  function lessonDone(stats, id) {
    const value = stats && stats.lessons ? stats.lessons[id] : null;
    if (!value) return false;
    if (value === true) return true;
    if (typeof value === 'object') return value.done !== false;
    return !!value;
  }

  function lessonEntry(value) {
    if (value === true) return { done: true, at: 0 };
    if (typeof value === 'number' && Number.isFinite(value)) return { done: true, at: value };
    if (value && typeof value === 'object') {
      return {
        done: value.done !== false,
        at: Number(value.at) || 0,
        migrated: !!value.migrated,
        migratedFrom: value.migratedFrom || null
      };
    }
    return null;
  }

  App.isLessonDone = function (id) {
    return lessonDone(App.state && App.state.stats, id);
  };

  App.lessonTotals = function () {
    const lessons = App.D.LESSONS || [];
    const done = lessons.filter((lesson) => App.isLessonDone(lesson.id)).length;
    return { done, total: lessons.length };
  };

  App.gatePassed = function (chapterId) {
    const gates = App.state && App.state.stats ? App.state.stats.lessonGates : null;
    const gate = gates ? gates[chapterId] : null;
    return !!(gate && gate.passed);
  };

  App.gateInfo = function (chapterId) {
    const gates = App.state && App.state.stats ? App.state.stats.lessonGates : null;
    return gates && gates[chapterId] ? gates[chapterId] : null;
  };

  App.isChapterUnlocked = function (chapterId) {
    const chapters = App.D.LESSON_CHAPTERS || [];
    if (!chapters.length) return true;
    const index = chapters.findIndex((chapter) => chapter.id === chapterId);
    if (index < 0) return false;
    if (index === 0) return true;
    const previous = chapters[index - 1];
    const lessons = App.D.getChapterLessons ? App.D.getChapterLessons(previous.id) : [];
    const allDone = lessons.length > 0 && lessons.every((lesson) => App.isLessonDone(lesson.id));
    const gateOk = !previous.gate || App.gatePassed(previous.id);
    return allDone && gateOk;
  };

  App.isLessonUnlocked = function (lessonId) {
    const chapters = App.D.LESSON_CHAPTERS || [];
    if (!chapters.length) return true;
    const lesson = App.D.getLesson ? App.D.getLesson(lessonId) : null;
    if (!lesson) return false;
    if (!App.isChapterUnlocked(lesson.chapterId)) return false;
    if (App.isLessonDone(lessonId)) return true;
    const lessons = App.D.getChapterLessons ? App.D.getChapterLessons(lesson.chapterId) : [];
    const index = lessons.findIndex((item) => item.id === lessonId);
    if (index <= 0) return true;
    return App.isLessonDone(lessons[index - 1].id);
  };

  App.lessonState = function (lessonId) {
    if (App.isLessonDone(lessonId)) return 'done';
    if (!App.isLessonUnlocked(lessonId)) return 'locked';
    return 'current';
  };

  App.chapterProgress = function (chapterId) {
    const chapter = App.D.getChapter ? App.D.getChapter(chapterId) : null;
    const lessons = App.D.getChapterLessons ? App.D.getChapterLessons(chapterId) : [];
    const done = lessons.filter((lesson) => App.isLessonDone(lesson.id)).length;
    return {
      chapter,
      lessons,
      done,
      total: lessons.length,
      allDone: lessons.length > 0 && done >= lessons.length,
      gate: chapter && chapter.gate ? chapter.gate : null,
      gatePassed: !chapter || !chapter.gate ? true : App.gatePassed(chapterId),
      unlocked: App.isChapterUnlocked(chapterId)
    };
  };

  App.currentTarget = function () {
    const chapters = App.D.LESSON_CHAPTERS || [];
    for (const chapter of chapters) {
      if (!App.isChapterUnlocked(chapter.id)) break;
      const lessons = App.D.getChapterLessons ? App.D.getChapterLessons(chapter.id) : [];
      const next = lessons.find((lesson) => !App.isLessonDone(lesson.id));
      if (next) return { type: 'lesson', lesson: next, chapter };
      if (chapter.gate && !App.gatePassed(chapter.id)) {
        return { type: 'gate', chapter, gate: chapter.gate };
      }
    }
    return { type: 'complete' };
  };

  App.lessonNextTarget = function (lessonId) {
    const lesson = App.D.getLesson ? App.D.getLesson(lessonId) : null;
    if (!lesson) return null;
    const next = App.D.getNextLesson ? App.D.getNextLesson(lessonId) : null;
    if (next) return { type: 'lesson', lesson: next, chapter: App.D.getChapter ? App.D.getChapter(next.chapterId) : null };
    const chapter = App.D.getChapter ? App.D.getChapter(lesson.chapterId) : null;
    if (chapter && chapter.gate && !App.gatePassed(chapter.id)) {
      return { type: 'gate', chapter, gate: chapter.gate };
    }
    const chapters = App.D.LESSON_CHAPTERS || [];
    const index = chapters.findIndex((item) => item.id === lesson.chapterId);
    const nextChapter = chapters[index + 1];
    if (nextChapter && App.isChapterUnlocked(nextChapter.id)) {
      const first = (App.D.getChapterLessons ? App.D.getChapterLessons(nextChapter.id) : [])[0];
      if (first) return { type: 'lesson', lesson: first, chapter: nextChapter };
    }
    return { type: 'complete' };
  };

  App.markLessonDone = function (lessonId) {
    if (!App.state || !App.state.stats) return false;
    if (!App.state.stats.lessons || typeof App.state.stats.lessons !== 'object') {
      App.state.stats.lessons = {};
    }
    if (App.isLessonDone(lessonId)) return false;
    App.state.stats.lessons[lessonId] = { done: true, at: Date.now() };
    if (App.markActivity) App.markActivity();
    if (App.save) App.save();
    return true;
  };

  App.passGate = function (chapterId, info) {
    const chapter = App.D.getChapter ? App.D.getChapter(chapterId) : null;
    if (!chapter || !chapter.gate || !App.state || !App.state.stats) return false;
    if (!App.state.stats.lessonGates || typeof App.state.stats.lessonGates !== 'object') {
      App.state.stats.lessonGates = {};
    }
    if (App.gatePassed(chapterId)) return false;
    App.state.stats.lessonGates[chapterId] = Object.assign({
      passed: true,
      at: Date.now(),
      chapterId,
      gateName: chapter.gate.name,
      botId: chapter.gate.botId,
      botRating: chapter.gate.rating,
      source: 'exam'
    }, info || {});
    if (App.markActivity) App.markActivity();
    if (App.save) App.save();
    return true;
  };

  function playerWonBotGame(record) {
    if (!record || record.status !== 'finished' || record.mode !== 'bot') return false;
    if (record.branchPly != null || record.sourceId != null) return false;
    if (record.training || record.friendly) return false;
    if (record.botRating == null || !Number.isFinite(Number(record.botRating))) return false;
    if (record.playerColor === 'w' && record.result === '1-0') return true;
    if (record.playerColor === 'b' && record.result === '0-1') return true;
    return false;
  }

  function scanHistoricalGates(s) {
    if (!s || !s.stats || !Array.isArray(s.games)) return false;
    if (!s.stats.lessonGates || typeof s.stats.lessonGates !== 'object') s.stats.lessonGates = {};
    let changed = false;
    const games = s.games;
    for (const chapter of (App.D.LESSON_CHAPTERS || [])) {
      const existing = s.stats.lessonGates[chapter.id];
      if (!chapter.gate || (existing && existing.passed)) continue;
      const win = games.find((record) => playerWonBotGame(record)
        && Number(record.botRating) >= Number(chapter.gate.rating));
      if (!win) continue;
      s.stats.lessonGates[chapter.id] = {
        passed: true,
        at: Number(win.finishedAt) || Number(win.updatedAt) || Date.now(),
        chapterId: chapter.id,
        gateName: chapter.gate.name,
        botId: chapter.gate.botId,
        botRating: Number(win.botRating),
        gameId: win.id,
        source: 'history'
      };
      changed = true;
    }
    return changed;
  }

  App.scanHistoricalGates = function () {
    const changed = scanHistoricalGates(App.state);
    if (changed && App.save) App.save();
    return changed;
  };

  function migrateLessonProgress(s) {
    if (!s.stats || typeof s.stats !== 'object') s.stats = defaults().stats;
    const stats = s.stats;
    let changed = false;
    if (!stats.lessons || typeof stats.lessons !== 'object' || Array.isArray(stats.lessons)) {
      stats.lessons = {};
      changed = true;
    }
    if (!stats.lessonGates || typeof stats.lessonGates !== 'object' || Array.isArray(stats.lessonGates)) {
      stats.lessonGates = {};
      changed = true;
    }
    // Normalize legacy booleans/timestamps into one shape.
    for (const key of Object.keys(stats.lessons)) {
      const normalized = lessonEntry(stats.lessons[key]);
      if (!normalized) {
        delete stats.lessons[key];
        changed = true;
        continue;
      }
      if (typeof stats.lessons[key] !== 'object' || stats.lessons[key].done !== normalized.done) {
        stats.lessons[key] = normalized;
        changed = true;
      }
    }
    const legacyIds = App.D.LEGACY_LESSON_IDS || [];
    const legacyMap = App.D.LEGACY_LESSON_MAP || {};
    const hadLegacy = legacyIds.some((id) => !!stats.lessons[id]);
    if (!hadLegacy) return changed;
    for (const oldId of legacyIds) {
      if (!stats.lessons[oldId]) continue;
      const targets = legacyMap[oldId] || [];
      for (const target of targets) {
        if (!stats.lessons[target]) {
          stats.lessons[target] = { done: true, at: Date.now(), migrated: true, migratedFrom: oldId };
          changed = true;
        }
      }
    }
    // A graduate of the old 11-lesson course has already covered the material
    // of the first two chapters. Credit it once, keeping the bot gate intact.
    const allLegacyDone = legacyIds.length > 0 && legacyIds.every((id) => !!stats.lessons[id]);
    if (allLegacyDone) {
      for (const chapterId of ['basics', 'rules']) {
        for (const lesson of (App.D.getChapterLessons ? App.D.getChapterLessons(chapterId) : [])) {
          if (!stats.lessons[lesson.id]) {
            stats.lessons[lesson.id] = { done: true, at: Date.now(), migrated: true };
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  App.migrateLessonProgress = function () {
    return migrateLessonProgress(App.state);
  };

  App.loadState = function () {
    let s = defaults();
    let rawData = null;
    let stateDirty = false;
    let mainData = null;
    let backupData = null;
    try {
      const raw = localStorage.getItem(App.KEY);
      if (raw) {
        try { mainData = JSON.parse(raw); }
        catch (e) { console.warn('state load', e); }
      }
    } catch (e) { console.warn('state load', e); }
    try {
      const rawBackup = localStorage.getItem(SAVE_BACKUP_KEY);
      if (rawBackup) {
        try { backupData = JSON.parse(rawBackup); }
        catch (e) { console.warn('state backup load', e); }
      }
    } catch (e) { console.warn('state backup load', e); }
    const mainAt = Number(mainData && mainData.savedAt) || 0;
    const backupAt = Number(backupData && backupData.savedAt) || 0;
    if (backupData && (!mainData || backupAt > mainAt)) {
      rawData = backupData;
      stateDirty = true;
    } else if (mainData) {
      rawData = mainData;
    }
    if (rawData && typeof rawData === 'object' && !Array.isArray(rawData)) s = deepMerge(s, rawData);
    if (!s.settings || typeof s.settings !== 'object' || Array.isArray(s.settings)) {
      s.settings = defaults().settings;
      stateDirty = true;
    }
    // Existing installs predate this option; local games flipped automatically
    // once the feature shipped, so an absent value must mean "on".
    s.settings.autoFlipLocal = s.settings.autoFlipLocal !== false;
    s.settings.notifications = s.settings.notifications !== false;
    s.settings.analysisBestArrows = s.settings.analysisBestArrows !== false;
    s.settings.analysisThreatArrows = s.settings.analysisThreatArrows !== false;
    const hadRatingSnapshot = !!(rawData && rawData.stats && rawData.stats.ratingSnapshot);
    const hadBotId = !!(rawData && rawData.prefs && rawData.prefs.botId);
    if (!hadBotId && s.prefs.botRating != null) {
      const legacy = App.D.BOTS.find((b) => !b.isProcessor && !b.isSpecial && b.rating === Number(s.prefs.botRating));
      if (legacy) s.prefs.botId = legacy.id;
    }
    s.prefs.processorRating = App.D.normalizeCpuRating(s.prefs.processorRating);
    let selected = App.D.BOTS.find((b) => b.id === s.prefs.botId);
    if (!selected) selected = App.D.BOTS.find((b) => b.id === 'sofia') || App.D.BOTS[0];
    s.prefs.botId = selected.id;
    s.prefs.botRating = selected.isProcessor ? s.prefs.processorRating : selected.rating;
    const cleanCrowns = {};
    if (s.crowns && typeof s.crowns === 'object') {
      for (const key of Object.keys(s.crowns)) {
        const n = Math.max(0, Math.min(3, Math.round(Number(s.crowns[key]) || 0)));
        if (n > 0) cleanCrowns[key] = n;
      }
    }
    s.crowns = cleanCrowns;

    // Keep the rating snapshot independent from the archive. Old saves did
    // not have one, so their archive completeness is unknown: preserve the
    // current rating and never rebuild it from a possibly partial archive.
    if (!s.stats || typeof s.stats !== 'object') {
      s.stats = defaults().stats;
      stateDirty = true;
    }
    const stats = s.stats;
    const ratingValue = Number(stats.rating);
    stats.rating = stats.rating != null && stats.rating !== '' && Number.isFinite(ratingValue) ? ratingValue : 1200;
    stats.games = Math.max(0, Math.round(Number(stats.games) || 0));
    stats.wins = Math.max(0, Math.round(Number(stats.wins) || 0));
    stats.draws = Math.max(0, Math.round(Number(stats.draws) || 0));
    stats.losses = Math.max(0, Math.round(Number(stats.losses) || 0));
    stats.history = Array.isArray(stats.history) ? stats.history.slice(-120) : [];
    if (!rawData) {
      stats.ratingSnapshot = ratingSnapshot(stats);
      stats.ratingArchiveComplete = true;
    } else if (!hadRatingSnapshot) {
      stats.ratingSnapshot = ratingSnapshot(stats);
      stats.ratingArchiveComplete = false;
      stateDirty = true;
    } else {
      const rawStats = rawData.stats || {};
      const snap = stats.ratingSnapshot || {};
      const normalized = ratingSnapshot(snap);
      if (rawStats.rating == null) stats.rating = normalized.rating;
      if (rawStats.games == null) stats.games = normalized.games;
      if (rawStats.wins == null) stats.wins = normalized.wins;
      if (rawStats.draws == null) stats.draws = normalized.draws;
      if (rawStats.losses == null) stats.losses = normalized.losses;
      if (rawStats.history == null) stats.history = normalized.history;
      if (snap.rating == null) normalized.rating = stats.rating;
      if (snap.games == null) normalized.games = stats.games;
      if (snap.wins == null) normalized.wins = stats.wins;
      if (snap.draws == null) normalized.draws = stats.draws;
      if (snap.losses == null) normalized.losses = stats.losses;
      if (snap.history == null) normalized.history = stats.history.slice(-120).map((h) => Object.assign({}, h));
      stats.ratingSnapshot = normalized;
      if (typeof rawStats.ratingArchiveComplete !== 'boolean') {
        stats.ratingArchiveComplete = false;
        stateDirty = true;
      }
    }
    if (migrateLessonProgress(s)) stateDirty = true;

    // Archive of played games. The older app kept only one `savedGame`;
    // migrate it through the same normalizer as the current archive.
    let archiveDirty = false;
    const seenIds = new Set();
    const rawGames = Array.isArray(s.games) ? s.games : [];
    s.games = [];
    for (const raw of rawGames) {
      const rec = normalizeGameRecord(raw, seenIds);
      if (!rec) { archiveDirty = true; continue; }
      if (rec.id !== raw.id || rec.mode !== raw.mode || rec.playerColor !== raw.playerColor
        || rec.timeId !== raw.timeId || rec.status !== raw.status || rec.result !== raw.result
        || rec.moves.length !== (Array.isArray(raw.moves) ? raw.moves.length : 0)) {
        archiveDirty = true;
      }
      s.games.push(rec);
    }
    const legacySaved = s.savedGame;
    if (legacySaved && typeof legacySaved === 'object') {
      const legacyKey = legacySaved.id != null ? String(legacySaved.id).trim() : '';
      if (!legacyKey || !seenIds.has(legacyKey)) {
        const legacyRec = normalizeGameRecord(legacySaved, seenIds);
        if (legacyRec && legacyRec.moves.length) s.games.unshift(legacyRec);
      }
      archiveDirty = true;
    }
    s.savedGame = null;
    if (scanHistoricalGates(s)) stateDirty = true;
    if (archiveDirty || stateDirty) {
      s.savedAt = Date.now();
      try { localStorage.setItem(App.KEY, JSON.stringify(s)); } catch (e) { console.warn('state migrate save', e); }
    }
    return s;
  };

  let saveNoticeAt = 0;
  function notifySaveError(message) {
    const now = Date.now();
    if (saveNoticeAt && now - saveNoticeAt < 6000) return;
    saveNoticeAt = now;
    try { if (App.toast) App.toast(message, 'red'); } catch (e) {}
  }

  function recoverSave(error) {
    let json = '';
    try { json = JSON.stringify(App.state); } catch (e) { json = ''; }
    if (!json) {
      notifySaveError('Не удалось сохранить данные: состояние повреждено.');
      return false;
    }
    const quota = !!error && (error.name === 'QuotaExceededError'
      || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' || error.code === 22 || error.code === 1014);
    let backupOk = false;
    const writeBackup = (payload) => {
      if (!payload) return false;
      try { localStorage.setItem(SAVE_BACKUP_KEY, payload); return true; }
      catch (e) { return false; }
    };
    backupOk = writeBackup(json);
    if (!quota) {
      notifySaveError(backupOk
        ? 'Не удалось сохранить данные. Резервная копия сохранена.'
        : 'Не удалось сохранить данные.');
      return false;
    }

    const games = App.state && Array.isArray(App.state.games) ? App.state.games : [];
    const finished = games
      .filter((g) => g && g.status === 'finished')
      .sort((a, b) => (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0));
    let removed = 0;
    let removedRated = false;
    for (const game of finished) {
      const idx = games.indexOf(game);
      if (idx < 0) continue;
      if (App.isRatedGame(game)) removedRated = true;
      games.splice(idx, 1);
      removed++;
      if (removedRated && App.state.stats) App.state.stats.ratingArchiveComplete = false;
      try {
        localStorage.setItem(App.KEY, JSON.stringify(App.state));
        try { localStorage.removeItem(SAVE_BACKUP_KEY); } catch (e) {}
        notifySaveError('Хранилище было заполнено. Удалены старые партии: ' + removed + '.');
        return true;
      } catch (e) {}
      if (removed >= 25) break;
    }

    if (App.state && (App.state.lastPgn || App.state.lastGame)) {
      App.state.lastPgn = '';
      App.state.lastGame = null;
      try {
        localStorage.setItem(App.KEY, JSON.stringify(App.state));
        try { localStorage.removeItem(SAVE_BACKUP_KEY); } catch (e) {}
        notifySaveError('Данные сохранены после очистки временных данных.');
        return true;
      } catch (e) {}
    }

    if (!backupOk) {
      try { backupOk = writeBackup(JSON.stringify(App.state)); } catch (e) {}
    }
    notifySaveError(backupOk
      ? 'Не удалось сохранить данные. Резервная копия сохранена.'
      : 'Не удалось сохранить данные. Освободите место на устройстве.');
    return false;
  }

  App.save = function () {
    if (!App.state) return false;
    try {
      if (App.state.stats) App.state.stats.ratingSnapshot = ratingSnapshot(App.state.stats);
      App.state.savedAt = Date.now();
      localStorage.setItem(App.KEY, JSON.stringify(App.state));
      try { localStorage.removeItem(SAVE_BACKUP_KEY); } catch (e) {}
      return true;
    } catch (e) {
      console.warn('state save', e);
      return recoverSave(e);
    }
  };
  App.captureRatingSnapshot = function (stats) {
    return ratingSnapshot(stats || (App.state && App.state.stats));
  };
  App.syncRatingSnapshot = function () {
    const st = App.state && App.state.stats;
    if (!st) return null;
    st.ratingSnapshot = ratingSnapshot(st);
    return st.ratingSnapshot;
  };

  App.todayKey = function (d) {
    const x = d || new Date();
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  };
  // A stable number for the local calendar day. Using Date.UTC on the local
  // year/month/day avoids both the UTC-midnight rotation bug and DST gaps.
  App.dayNumber = function (d) {
    const x = d || new Date();
    return Math.floor(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86400000);
  };
  App.daysBetween = function (a, b) {
    if (!a || !b) return 99;
    const da = new Date(a + 'T00:00:00'), db = new Date(b + 'T00:00:00');
    return Math.round((db - da) / 86400000);
  };
  App.pluralDays = function (n) {
    const x = Math.abs(Number(n) || 0);
    const d = x % 10, h = x % 100;
    if (d === 1 && h !== 11) return 'день';
    if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return 'дня';
    return 'дней';
  };
  App.pluralMoves = function (n) {
    const x = Math.abs(Number(n) || 0);
    const d = x % 10, h = x % 100;
    if (d === 1 && h !== 11) return 'ход';
    if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return 'хода';
    return 'ходов';
  };

  // A missed day must clear the visible streak even when the app stays open
  // overnight. Called from updateChrome, so it covers every screen.
  App.normalizeStreak = function () {
    if (!App.state || !App.state.stats) return false;
    const st = App.state.stats;
    if (!st.lastSolve) return false;
    if (App.daysBetween(st.lastSolve, App.todayKey()) > 1 && st.streak !== 0) {
      st.streak = 0;
      return true;
    }
    return false;
  };

  // Credit one day of activity to the flame streak. A move in a bot/local
  // game, a solved puzzle or a finished lesson all count, but only once per
  // local calendar day. lastSolve keeps its old name for saved-state
  // compatibility; it now stores the last day that was credited.
  App.markActivity = function () {
    if (!App.state || !App.state.stats) return false;
    const st = App.state.stats;
    const today = App.todayKey();
    App.normalizeStreak();
    if (st.lastSolve === today) {
      App.syncNotifications();
      return false;
    }
    if (st.lastSolve && App.daysBetween(st.lastSolve, today) === 1) st.streak = (st.streak || 0) + 1;
    else st.streak = 1;
    st.bestStreak = Math.max(st.bestStreak || 0, st.streak);
    st.lastSolve = today;
    App.save();
    App.updateChrome();
    App.syncNotifications();
    return true;
  };

  // The native Android shell owns the alarm schedule. Sending the current
  // streak and last activity day on every save keeps its pressure copy honest:
  // a solved lesson/puzzle immediately cancels the evening "streak at risk"
  // reminder and moves the next comeback to the 24-hour mark.
  App.syncNotifications = function (requestPermission) {
    const bridge = global.GambitNative;
    if (!bridge || !bridge.notificationsSync || !App.state) return false;
    const s = App.state;
    const st = s.stats || {};
    const p = s.profile || {};
    const lessons = st.lessons && typeof st.lessons === 'object' ? Object.keys(st.lessons).length : 0;
    const gates = st.lessonGates && typeof st.lessonGates === 'object'
      ? Object.keys(st.lessonGates).filter((id) => st.lessonGates[id] && st.lessonGates[id].passed).length
      : 0;
    try {
      bridge.notificationsSync(JSON.stringify({
        enabled: s.settings.notifications !== false,
        name: p.name || 'Игрок',
        streak: Math.max(0, Number(st.streak) || 0),
        bestStreak: Math.max(0, Number(st.bestStreak) || 0),
        lastSolve: st.lastSolve || '',
        lessonsDone: lessons + gates,
        puzzlesSolved: Math.max(0, Number(st.puzzlesSolved) || 0),
        rating: Math.round(Number(st.rating) || 1200),
        today: App.todayKey(),
        requestPermission: !!requestPermission
      }));
      return true;
    } catch (e) {
      return false;
    }
  };

  global.gambitNotificationPermission = function (granted) {
    if (!App.state) return;
    if (granted) {
      App.syncNotifications();
      App.toast('Уведомления включены', 'green');
      return;
    }
    App.state.settings.notifications = false;
    App.save();
    App.syncNotifications();
    const btn = document.querySelector('[data-act="toggle-setting"][data-key="notifications"]');
    if (btn) btn.classList.remove('on');
    App.toast('Уведомления запрещены в системе', 'red');
  };

  App.haptic = function (ms) {
    if (!App.state.settings.haptics) return;
    try {
      if (global.navigator && navigator.vibrate) navigator.vibrate(ms || 12);
      else if (global.GambitNative && GambitNative.vibrate) GambitNative.vibrate(ms || 12);
    } catch (e) {}
  };
  App.click = function () { App.sound.click(); App.haptic(6); };

  App.toast = function (msg, type) {
    const root = $('#toast-root');
    if (!root) return;
    // Re-trigger an existing message instead of stacking duplicates. The old
    // node is removed first so the entrance animation starts from scratch.
    Array.from(root.querySelectorAll('.toast')).forEach((old) => {
      if (old.textContent === msg) old.remove();
    });
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; el.style.transition = '.25s'; }, 2200);
    setTimeout(() => el.remove(), 2550);
  };

  App.icon = function (name, size, cls) { return App.U.icon(name, size, cls); };
  App.reviewIcon = function (category, short, size, cls) { return App.U.reviewIcon(category, short, size, cls); };
  App.avatarHTML = function (avatarIdx, cls) {
    return `<span class="${cls || ''}">${App.U.avatarSVG(App.D.AVATARS[avatarIdx] || App.D.AVATARS[0])}</span>`;
  };

  App.botAvatar = function (bot, patricia) {
    if (bot && bot.isProcessor) return App.U.processorAvatar();
    if (bot && bot.avatarSrc) {
      const src = patricia && bot.avatarSrcRed ? bot.avatarSrcRed : bot.avatarSrc;
      return App.U.avatarSVG({ src });
    }
    const cfg = App.D.AVATARS[bot && bot.avatar] || App.D.AVATARS[0];
    return App.U.avatarSVG(cfg);
  };
  App.playerAvatar = function () {
    return App.U.avatarSVG(App.D.AVATARS[App.state.profile.avatar] || App.D.AVATARS[0]);
  };
  App.flag = function (code, w) { return App.U.flagSVG(code, w || 17); };

  App.botCrowns = function (botId) {
    const n = App.state && App.state.crowns ? Number(App.state.crowns[botId]) : 0;
    return Number.isFinite(n) ? Math.max(0, Math.min(3, Math.round(n))) : 0;
  };
  App.crownWord = function (n) {
    const x = Math.abs(Number(n) || 0);
    if (x % 10 === 1 && x % 100 !== 11) return 'корона';
    if (x % 10 >= 2 && x % 10 <= 4 && (x % 100 < 12 || x % 100 > 14)) return 'короны';
    return 'корон';
  };
  App.crownsHTML = function (n, cls) {
    n = Math.max(0, Math.min(3, Math.round(Number(n) || 0)));
    if (!n) return '';
    const label = n + ' ' + App.crownWord(n);
    return `<span class="crowns ${cls || ''}" title="${label}" aria-label="${label}">${Array.from({ length: n }).map(() => App.icon('crown', 12)).join('')}</span>`;
  };
  App.botLevelLabel = function (bot) {
    if (!bot) return '';
    if (bot.isProcessor || bot.isSpecial) return 'Особый';
    const labels = { beginner: 'Новичок', intermediate: 'Средний', advanced: 'Продвинутый' };
    return labels[bot.tier] || '';
  };
  App.botTag = function (bot) {
    if (!bot) return '';
    return bot.isProcessor ? 'Сложность ' + bot.rating + ' · настраивается' : bot.tag;
  };
  App.botRatingText = function (bot) {
    if (!bot) return '';
    if (bot.isProcessor) return 'Сложность ' + bot.rating;
    if (bot.isSpecial) return '300 → 2800';
    return String(bot.rating);
  };
  App.botCase = function (botOrId, form, rating) {
    const bot = typeof botOrId === 'string' ? App.D.getBot(botOrId, rating) : botOrId;
    if (!bot) return '';
    if (form === 'acc') return bot.nameAcc || bot.name || '';
    if (form === 'instr') return bot.nameInstr || bot.name || '';
    return bot.name || '';
  };
  App.savedBot = function (saved) {
    if (!saved) return null;
    return App.D.getBot(saved.botId || saved.bot || saved.botRating || App.state.prefs.botId, saved.botRating);
  };

  /* ---------------- GAME ARCHIVE ---------------- */
  App.newGameId = newGameId;
  App.getGames = function () {
    if (!App.state) return [];
    if (!Array.isArray(App.state.games)) App.state.games = [];
    return App.state.games;
  };
  App.findGame = function (id) {
    return App.getGames().find((g) => g && g.id === id) || null;
  };
  App.saveGameRecord = function (record) {
    if (!record || !record.id) return null;
    record.updatedAt = Date.now();
    const list = App.getGames();
    const i = list.findIndex((g) => g && g.id === record.id);
    if (i >= 0) {
      Object.assign(list[i], record);
      record = list[i];
    } else {
      list.unshift(record);
    }
    App.save();
    return record;
  };
  App.isBranchGame = function (game) {
    return !!(game && (game.unrated || game.sourceId || game.branchPly != null));
  };
  App.isRatedGame = function (game) {
    return !!(game && game.mode === 'bot' && game.status === 'finished'
      && game.result && game.result !== '*' && !App.isBranchGame(game));
  };
  App.ratingArchiveIsComplete = function () {
    const st = App.state && App.state.stats;
    if (!st || st.ratingArchiveComplete !== true || !st.ratingSnapshot) return false;
    const rated = App.getGames().filter((g) => App.isRatedGame(g));
    const games = Math.max(0, Math.round(Number(st.games) || 0));
    if (rated.length !== games) return false;
    if (games === 0 && Number(st.rating) !== 1200) return false;
    return rated.every((g) => g.oldRating != null && g.ratingDelta != null
      && Number.isFinite(Number(g.oldRating)) && Number.isFinite(Number(g.ratingDelta)));
  };
  App.rebuildStatsFromGames = function () {
    const st = App.state.stats;
    const rated = App.getGames()
      .filter((g) => App.isRatedGame(g))
      .sort((a, b) => (Number(a.finishedAt) || Number(a.updatedAt) || 0) - (Number(b.finishedAt) || Number(b.updatedAt) || 0));
    if (!App.ratingArchiveIsComplete()) {
      return {
        rating: st.rating, games: st.games, wins: st.wins, draws: st.draws, losses: st.losses,
        skipped: true
      };
    }
    let rating = 1200;
    let wins = 0, draws = 0, losses = 0;
    const history = [];
    rated.forEach((g) => {
      const bot = App.gameBot(g);
      const rawBotRating = g.botRating != null ? g.botRating : g.bot;
      const botRating = rawBotRating != null && Number.isFinite(Number(rawBotRating)) ? Number(rawBotRating) : 1200;
      const color = g.playerColor === 'b' ? 'b' : 'w';
      const score = g.result === '1/2-1/2' ? 0.5
        : g.result === '1-0' ? (color === 'w' ? 1 : 0)
        : g.result === '0-1' ? (color === 'w' ? 0 : 1) : 0.5;
      const old = rating;
      const expected = 1 / (1 + Math.pow(10, (botRating - old) / 400));
      let delta = Math.round(24 * (score - expected));
      if (score === 1) delta = Math.max(2, delta);
      else if (score === 0) delta = Math.min(-2, delta);
      else delta = Math.max(-3, Math.min(3, delta));
      rating = Math.max(400, old + delta);
      const appliedDelta = rating - old;
      if (score === 1) wins++;
      else if (score === 0) losses++;
      else draws++;
      history.push({
        gameId: g.id,
        t: Number(g.finishedAt) || Number(g.updatedAt) || Date.now(),
        rating,
        delta: appliedDelta,
        res: score === 1 ? 'win' : score === 0 ? 'loss' : 'draw',
        opp: (bot && bot.name) || g.botName || 'Бот',
        oppRating: botRating
      });
    });
    st.rating = rating;
    st.games = rated.length;
    st.wins = wins;
    st.draws = draws;
    st.losses = losses;
    st.history = history.slice(-120);
    App.syncRatingSnapshot();
    return { rating, games: rated.length, wins, draws, losses };
  };
  App.historyIndexForGame = function (game) {
    const st = App.state && App.state.stats;
    const hist = st && Array.isArray(st.history) ? st.history : [];
    if (!game) return -1;
    for (let i = hist.length - 1; i >= 0; i--) {
      if (hist[i] && hist[i].gameId === game.id) return i;
    }
    const deltaRaw = game.ratingDelta;
    const delta = deltaRaw != null && Number.isFinite(Number(deltaRaw)) ? Number(deltaRaw) : null;
    const color = game.playerColor === 'b' ? 'b' : 'w';
    const score = game.result === '1/2-1/2' ? 0.5
      : game.result === '1-0' ? (color === 'w' ? 1 : 0)
      : game.result === '0-1' ? (color === 'w' ? 0 : 1) : null;
    const res = score === 1 ? 'win' : score === 0 ? 'loss' : score === 0.5 ? 'draw' : null;
    const bot = App.gameBot(game);
    const opp = game.botName || (bot && bot.name) || 'Бот';
    const oldRating = game.oldRating != null && Number.isFinite(Number(game.oldRating)) ? Number(game.oldRating) : null;
    const ratingAfter = oldRating != null && delta != null ? oldRating + delta : null;
    for (let i = hist.length - 1; i >= 0; i--) {
      const h = hist[i];
      if (!h) continue;
      if (delta != null && Number(h.delta) === delta && h.res === res
        && (ratingAfter == null || Number(h.rating) === ratingAfter)
        && (!h.opp || h.opp === opp)) return i;
    }
    const t = Number(game.finishedAt) || Number(game.updatedAt) || 0;
    if (t) {
      let best = -1, bestDist = Infinity;
      for (let i = hist.length - 1; i >= 0; i--) {
        const ht = Number(hist[i] && hist[i].t);
        if (!ht) continue;
        const dist = Math.abs(ht - t);
        if (dist <= 5000 && dist < bestDist) { best = i; bestDist = dist; }
      }
      if (best >= 0) return best;
    }
    return -1;
  };
  App.removeGameRating = function (game) {
    if (!App.isRatedGame(game)) return false;
    const st = App.state.stats;
    const deltaRaw = game.ratingDelta;
    const delta = deltaRaw != null && Number.isFinite(Number(deltaRaw)) ? Number(deltaRaw) : null;
    const oldRating = game.oldRating != null && Number.isFinite(Number(game.oldRating)) ? Number(game.oldRating) : null;
    if (delta == null && oldRating == null) return false;
    if (Math.max(0, Math.round(Number(st.games) || 0)) === 0) return false;
    if (delta != null) {
      const currentValue = Number(st.rating);
      const current = st.rating != null && st.rating !== '' && Number.isFinite(currentValue) ? currentValue : 1200;
      st.rating = Math.max(400, current - delta);
    } else {
      st.ratingArchiveComplete = false;
    }
    st.games = Math.max(0, Math.round(Number(st.games) || 0) - 1);
    const color = game.playerColor === 'b' ? 'b' : 'w';
    const score = game.result === '1/2-1/2' ? 0.5
      : game.result === '1-0' ? (color === 'w' ? 1 : 0)
      : game.result === '0-1' ? (color === 'w' ? 0 : 1) : 0.5;
    if (score === 1) st.wins = Math.max(0, Math.round(Number(st.wins) || 0) - 1);
    else if (score === 0) st.losses = Math.max(0, Math.round(Number(st.losses) || 0) - 1);
    else st.draws = Math.max(0, Math.round(Number(st.draws) || 0) - 1);
    if (!Array.isArray(st.history)) st.history = [];
    const idx = App.historyIndexForGame(game);
    if (idx >= 0) st.history.splice(idx, 1);
    App.syncRatingSnapshot();
    return true;
  };

  App.deleteGame = function (id) {
    if (!id) return false;
    const list = App.getGames();
    const i = list.findIndex((g) => g && g.id === id);
    if (i < 0) return false;
    const removed = list.splice(i, 1)[0];
    if (App.ChessyReview && App.ChessyReview.deleteForGame) App.ChessyReview.deleteForGame(id);
    if (App.state.lastGame && App.state.lastGame.recordId === id) {
      App.state.lastGame = null;
      App.state.lastPgn = '';
    }
    // Local, unfinished and friendly games never contributed to the rating.
    // For a rated game remove only its recorded contribution instead of
    // rebuilding the whole rating from an archive that may be incomplete.
    if (!App.removeGameRating(removed) && App.isRatedGame(removed)) {
      App.state.stats.ratingArchiveComplete = false;
    }
    App.save();
    if (App.ui.tab === 'home' && !App.ui.screens.length) App.setTab('home', { keepScroll: true });
    return true;
  };
  App.askDeleteGame = function (id) {
    const record = App.findGame(id);
    if (!record) { App.toast('Партия не найдена', 'red'); return; }
    if (App.ui.gameScreen && App.ui.gameScreen.recordId === id) {
      App.toast('Сначала закройте эту партию', 'red');
      return;
    }
    const bot = record.mode === 'bot' ? App.gameBot(record) : null;
    const botName = record.botName || (bot && bot.name) || 'ботом';
    const moves = Math.ceil((Array.isArray(record.moves) ? record.moves.length : 0) / 2);
    const details = [moves + ' ' + App.pluralMoves(moves), App.gameDateText(record)].filter(Boolean).join(', ');
    const subject = record.status !== 'finished'
      ? (record.mode === 'bot' ? 'Незаконченная партия с ' + botName : 'Незаконченная партия вдвоём')
      : (record.mode === 'bot' ? 'Партия с ' + botName : 'Партия вдвоём');
    const rated = App.isRatedGame(record);
    App.confirm({
      title: 'Удалить партию?',
      text: `${subject} (${details}) будет удалена из сохранений. Это действие нельзя отменить.${rated ? ' Рейтинг и статистика будут скорректированы.' : ''}`,
      confirmText: 'Удалить',
      cancelText: 'Отмена',
      danger: true,
      icon: 'trash',
      tone: 'lose',
      onConfirm: () => {
        if (!App.deleteGame(id)) return;
        if (App.ui.tab === 'home') App.setTab('home', { keepScroll: true });
        App.toast('Партия удалена', 'green');
      }
    });
  };
  App.latestUnfinishedGame = function () {
    return App.getGames()
      .filter((g) => g && g.status !== 'finished' && Array.isArray(g.moves) && g.moves.length)
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))[0] || null;
  };
  App.gameBot = function (game) {
    if (!game || game.mode !== 'bot') return null;
    const rating = game.botRating != null ? game.botRating : game.bot;
    let bot = App.D.getBot(game.botId || game.bot || rating || App.state.prefs.botId, rating);
    if (!bot) return null;
    bot = Object.assign({}, bot);
    if (game.botName) bot.name = game.botName;
    if (game.botCountry) bot.country = game.botCountry;
    const avatar = Number(game.botAvatar);
    if (Number.isInteger(avatar) && avatar >= 0 && avatar < App.D.AVATARS.length) bot.avatar = avatar;
    return bot;
  };
  App.gamePlayerNames = function (game) {
    if (!game) return { white: 'Белые', black: 'Чёрные' };
    const player = game.playerName || App.state.profile.name || 'Игрок';
    if (game.mode !== 'bot') return { white: player, black: 'Гость' };
    const bot = App.gameBot(game);
    const opponent = game.botName || (bot && bot.name) || 'Бот';
    return game.playerColor === 'b'
      ? { white: opponent, black: player }
      : { white: player, black: opponent };
  };
  App.gameResultInfo = function (game) {
    const moves = game && Array.isArray(game.moves) ? game.moves : [];
    if (!game || game.status !== 'finished') {
      return { label: 'Не закончена', tone: 'open', detail: moves.length ? 'Можно продолжить' : 'Без ходов', result: '*' };
    }
    const reason = {
      checkmate: 'Мат', stalemate: 'Пат', time: 'Время', timeout: 'Время', resign: 'Сдача',
      agreement: 'Ничья по согласию', fifty: 'Правило 50 ходов', threefold: 'Троекратное повторение',
      material: 'Недостаточно материала', draw: 'Ничья'
    }[game.reason] || '';
    const result = game.result || '*';
    if (result === '1/2-1/2') return { label: 'Ничья', tone: 'draw', detail: reason, result };
    if (game.mode === 'local') {
      return {
        label: result === '1-0' ? 'Победа белых' : result === '0-1' ? 'Победа чёрных' : 'Партия',
        tone: 'local', detail: reason, result
      };
    }
    const playerWon = (result === '1-0' && game.playerColor === 'w') || (result === '0-1' && game.playerColor === 'b');
    const playerLost = (result === '1-0' && game.playerColor === 'b') || (result === '0-1' && game.playerColor === 'w');
    return {
      label: playerWon ? 'Победа' : playerLost ? 'Поражение' : 'Партия',
      tone: playerWon ? 'win' : playerLost ? 'loss' : 'draw',
      detail: reason, result
    };
  };
  App.gameDateText = function (game) {
    const t = Number(game && (game.finishedAt || game.updatedAt || game.startedAt));
    if (!t) return '';
    const d = new Date(t);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterday = d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (sameDay) return 'Сегодня, ' + hm;
    if (yesterday) return 'Вчера, ' + hm;
    return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getFullYear()).slice(-2);
  };

  App.updateChrome = function () {
    if (App.normalizeStreak()) App.save();
    const s = App.state;
    $('#streakCount').textContent = s.stats.streak || 0;
    $('#streakIcon').innerHTML = App.icon('flame', 18);
    $('#topAvatar').innerHTML = App.playerAvatar();
    const tabs = [
      { id: 'home', label: 'Играть', icon: 'pawn' },
      { id: 'puzzles', label: 'Задачи', icon: 'puzzle' },
      { id: 'lessons', label: 'Уроки', icon: 'cap' },
      { id: 'more', label: 'Ещё', icon: 'more' }
    ];
    $('#tabbar').innerHTML = tabs.map((t) => `
      <button class="tab ${App.ui.tab === t.id ? 'active' : ''}" data-act="tab" data-tab="${t.id}" aria-label="${t.label}">
        <span class="tab-icon">${App.icon(t.icon, 23)}</span><span>${t.label}</span>
      </button>`).join('');
  };

  /* ---------------- ROUTES ---------------- */
  // The browser build exposes stable URLs. The APK stays on file:// and uses
  // the same navigation without touching history.
  App.webRoutes = function () {
    return typeof location !== 'undefined'
      && /^https?:$/.test(location.protocol)
      // The APK serves assets from its own https origin and exposes a bridge.
      // It keeps relative paths and the native back button, not web history.
      && !global.GambitNative
      && location.hostname !== 'app.gambit.local'
      && typeof history !== 'undefined'
      && !!history.pushState;
  };

  App.routePath = function (path, replace) {
    if (!App.webRoutes()) return;
    try {
      const url = new URL(path, location.href);
      const next = url.pathname + url.search;
      const current = location.pathname + location.search;
      if (next === current) return;
      history[replace ? 'replaceState' : 'pushState']({ gambitRoute: next }, '', next);
    } catch (e) { /* file:// or a blocked history call */ }
  };

  App.tabRoutePath = function (tab) {
    return global.GambitRoutes ? global.GambitRoutes.tabPath(tab) : '/home';
  };

  App.gameRoutePath = function (id) {
    return global.GambitRoutes ? global.GambitRoutes.gamePath(id) : '/game/' + encodeURIComponent(String(id));
  };

  App.taskRoutePath = function (category) {
    return global.GambitRoutes ? global.GambitRoutes.taskPath(category) : '/tasks/' + encodeURIComponent(String(category));
  };

  App.lessonRoutePath = function (id) {
    return global.GambitRoutes ? global.GambitRoutes.lessonPath(id) : '/lessons/' + encodeURIComponent(String(id));
  };

  App.parseRoute = function (path) {
    if (global.GambitRoutes) {
      return global.GambitRoutes.parse(path || (typeof location !== 'undefined' ? location.pathname : '/home'));
    }
    return { tab: 'home' };
  };

  App.applyRoute = function (route, opts) {
    route = route || App.parseRoute();
    App._routeApplying = true;
    try {
      // Browser history is the source of truth when it changes. Drop any
      // sheet or full-screen view first, then mount the route's destination.
      while (App.ui.layers.length) {
        const layer = App.ui.layers[App.ui.layers.length - 1];
        try { layer.close(true); } catch (e) { App.ui.layers.pop(); }
      }
      App.ui.screens.slice().reverse().forEach((screen) => {
        try { screen.close(true); } catch (e) { /* already detached */ }
      });

      App.setTab(route.tab || 'home', { fromRoute: true });

      if (route.lesson) {
        const lesson = App.openLesson(route.lesson, 0, { fromRoute: true });
        if (!lesson) App.routePath('/lessons', true);
      } else if (route.daily) {
        const daily = App.openDailyPuzzle({ fromRoute: true });
        if (!daily) App.routePath('/tasks', true);
      } else if (route.category) {
        const category = App.openPuzzleCategory(route.category, { fromRoute: true });
        if (!category) App.routePath('/tasks', true);
      } else if (route.game && App.openGameRoute) {
        const game = App.openGameRoute(route.game, { fromRoute: true });
        if (!game) App.routePath('/home', true);
      }

      if (route.root || route.unknown) App.routePath('/home', true);
    } finally {
      App._routeApplying = false;
    }
  };

  App.setTab = function (tab, opts) {
    if (!['home', 'puzzles', 'lessons', 'more'].includes(tab)) tab = 'home';
    const keepScroll = !!(opts && opts.keepScroll);
    App.ui.tab = tab;
    if (!(opts && opts.fromRoute) && !App._routeApplying) {
      App.routePath(App.tabRoutePath(tab), !!(opts && opts.replaceUrl));
    }
    if (tab === 'home') App.ui.homeStamp++;
    App.updateChrome();
    const view = $('#view');
    // Re-rendering only to refresh a value must not replay the whole-page entrance
    // animation: on a phone that looks like a dark flash / full redraw.
    view.classList.toggle('no-page-anim', keepScroll);
    view.innerHTML = App.renderTab(tab);
    if (!keepScroll) window.scrollTo(0, 0);
    App.afterTabRender(tab);
    if (tab === 'lessons' && !keepScroll) App.scrollLessonsToCurrent();
  };

  App.renderTab = function (tab) {
    if (tab === 'home') return App.renderHome();
    if (tab === 'puzzles') return App.renderPuzzles();
    if (tab === 'lessons') return App.renderLessons();
    return App.renderMore();
  };

  App.afterTabRender = function (tab) {
    if (tab === 'home') App.hydrateSavedGameReviews();
    if (tab === 'lessons') App.paintLessonPath();
    if (tab === 'more') App.paintChart();
  };

  /* ---------------- HOME ---------------- */
  App.renderSavedGames = function () {
    const games = App.getGames().slice().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    if (!games.length) {
      return `
      <div class="section-head"><h2>Мои партии</h2><span class="muted tiny">0</span></div>
      <div class="game-history-empty">${App.icon('board', 22)}<span>Сыграйте партию — она появится здесь и её можно будет посмотреть или продолжить.</span></div>`;
    }
    const rows = games.map((g) => {
      const bot = g.mode === 'bot' ? App.gameBot(g) : null;
      const info = App.gameResultInfo(g);
      const names = App.gamePlayerNames(g);
      const tc = App.D.getTimeControl(g.timeId);
      const moveCount = Math.ceil((g.moves || []).length / 2);
      const avatar = g.mode === 'bot' && bot
        ? App.botAvatar(bot)
        : `<span class="sg-av-icon">${App.icon('users', 23)}</span>`;
      const name = g.mode === 'bot'
        ? (g.botName || (bot && bot.name) || 'Бот')
        : 'Игра вдвоём';
      const vs = g.mode === 'bot' ? `${names.white} — ${names.black}` : 'На одном устройстве';
      const open = g.status !== 'finished';
      const friendly = App.isBranchGame(g);
      const meta = `${tc.minutes ? tc.label : '∞'} · ${moveCount} ${App.pluralMoves(moveCount)}${friendly ? ' · товарищеская' : ''}${!open && info.detail ? ' · ' + info.detail : ''}`;
      return `
      <div class="saved-game ${open ? 'open' : ''} ${info.tone}">
        <button class="sg-main" data-act="view-saved-game" data-id="${esc(g.id)}">
          <span class="sg-av">${avatar}</span>
          <span class="sg-info">
            <span class="sg-top"><span class="sg-name">${esc(name)}</span><span class="sg-badge ${info.tone}">${esc(info.label)}</span></span>
            <span class="sg-sub"><span class="sg-sub-text">${esc(vs)}</span>${!open ? `<span class="sg-review" data-review-game="${esc(g.id)}" hidden></span>` : ''}</span>
            <span class="sg-meta"><span class="sg-meta-text">${esc(meta)} · ${esc(App.gameDateText(g))}</span></span>
          </span>
        </button>
        <button class="sg-action ${open ? 'primary' : ''}" data-act="${open ? 'resume-saved-game' : 'view-saved-game'}" data-id="${esc(g.id)}" aria-label="${open ? 'Продолжить партию' : 'Смотреть партию'}" title="${open ? 'Продолжить партию' : 'Смотреть партию'}">
          ${open ? 'Продолжить' : 'Смотреть'}${open ? App.icon('play', 12) : App.icon('eye', 13)}
        </button>
        <button class="sg-del" data-act="delete-saved-game" data-id="${esc(g.id)}" aria-label="Удалить партию" title="Удалить партию">
          ${App.icon('trash', 15)}
        </button>
      </div>`;
    }).join('');
    return `
      <div class="section-head"><h2>Мои партии</h2><span class="muted tiny">${games.length}</span></div>
      <div class="game-history">${rows}</div>`;
  };

  App.reviewBadgeText = function (review) {
    if (!review) return '';
    if (review.mode === 'bot') {
      const color = review.playerColor || 'w';
      const acc = review.accuracy && review.accuracy[color];
      return acc == null ? 'Разбор' : acc + '%';
    }
    const w = review.accuracy && review.accuracy.w;
    const b = review.accuracy && review.accuracy.b;
    if (w != null && b != null) return w + '/' + b;
    if (w != null || b != null) return (w != null ? w : b) + '%';
    return 'Разбор';
  };

  App.hydrateSavedGameReviews = function (force) {
    if (!global.ChessyReview || !global.ChessyReview._store || !global.ChessyReview._store.get) return;
    document.querySelectorAll('.sg-review[data-review-game]').forEach((el) => {
      if (el.dataset.reviewLoaded && !force) return;
      el.dataset.reviewLoaded = '1';
      global.ChessyReview._store.get(el.dataset.reviewGame).then((review) => {
        if (!el.isConnected) return;
        if (!review || review.incomplete) {
          el.hidden = true;
          el.textContent = '';
          el.title = '';
          el.dataset.reviewLoaded = '';
          return;
        }
        const text = App.reviewBadgeText(review);
        el.innerHTML = `${App.icon('chart', 10)}<span>${esc(text)}</span>`;
        el.title = 'Разбор партии: ' + text;
        el.hidden = false;
      }).catch(() => {
        if (!el.isConnected) return;
        el.hidden = true;
        el.textContent = '';
        el.title = '';
        el.dataset.reviewLoaded = '';
      });
    });
  };

  App.renderHome = function () {
    const s = App.state;
    const bot = App.D.getBot(s.prefs.botId || s.prefs.botRating, s.prefs.processorRating);
    const tc = App.D.getTimeControl(s.prefs.timeControl);
    const saved = App.latestUnfinishedGame();
    const savedBot = saved ? App.gameBot(saved) : null;
    const savedFriendly = saved ? App.isBranchGame(saved) : false;
    const solved = Object.values(s.stats.puzzleDone || {}).filter(Boolean).length;
    const totalPuzzles = App.D.PUZZLES.length;
    return `
    <div class="page home-page">
      <div class="home-col-left">
      <div class="home-group home-puzzle-group">
        <div class="home-puzzle-panel">
          <button class="hp-main" data-act="tab" data-tab="puzzles">
            <span class="hp-ico">${App.icon('puzzle', 24)}</span>
            <span class="hp-copy"><span class="hp-title">Решение задачи</span><span class="hp-sub">Все задачи и категории</span></span>
            <span class="hp-arrow">${App.icon('chevron', 16)}</span>
          </button>
          <button class="hp-count" data-act="tab" data-tab="puzzles" aria-label="Решено задач: ${solved} из ${totalPuzzles}">
            <span class="hp-num">${solved}</span><span class="hp-lbl">из ${totalPuzzles}</span>
          </button>
        </div>

        ${saved ? `
        <button class="continue-card" data-act="resume-saved-game" data-id="${esc(saved.id)}">
          <span class="cc-av">${saved.mode === 'bot' && savedBot ? App.botAvatar(savedBot) : App.icon('user', 26)}</span>
          <span class="cc-main"><span class="cc-kicker">Партия не закончена · ${saved.mode === 'bot' && savedBot ? esc(savedBot.name) : 'вдвоём'}${savedFriendly ? ' · товарищеская' : ''}</span><span class="cc-title">Продолжить партию</span></span>
          <span class="cc-arrow">${App.icon('arrowRight', 18)}</span>
        </button>` : ''}
      </div>

      <div class="home-history">${App.renderSavedGames()}</div>
      </div>

      <div class="home-group home-play-group">
      <div class="card home-hero">
        <div class="row" style="margin-bottom:11px">
          <span class="mini-label">Соперник</span>
          <span class="spacer"></span>
          <button class="mini-link" data-act="pick-bot">Сменить ${App.icon('chevron', 12)}</button>
        </div>
        <div class="opponent-line">
          <span class="opp-avatar">${App.botAvatar(bot)}</span>
          <span class="opp-meta">
            <span class="opp-name">${esc(bot.name)}</span>
            <span class="opp-rating">${bot.isProcessor ? `${App.icon('cpu', 15)} Сложность ${bot.rating}` : bot.isSpecial ? App.botRatingText(bot) : `${bot.rating} ${App.flag(bot.country, 17)}`} ${App.crownsHTML(App.botCrowns(bot.id))}</span>
            <span class="opp-tag">${esc(App.botTag(bot))}</span>
          </span>
          <span class="bot-level-badge ${(bot.isProcessor || bot.isSpecial) ? 'special' : ''}">${App.botLevelLabel(bot)}</span>
        </div>
        <div class="mini-label" style="margin-top:16px">Контроль времени</div>
        <div class="time-chips">
          ${App.D.TIME_CONTROLS.map((t) => `<button class="time-chip ${t.id === tc.id ? 'selected' : ''}" data-act="set-time" data-id="${t.id}"><span>${t.label}</span><small>${t.sub}</small></button>`).join('')}
        </div>
        <div class="mini-label" style="margin-top:14px">Ваш цвет</div>
        <div class="color-choice">
          <button class="color-opt ${s.prefs.color === 'w' ? 'selected' : ''}" data-act="set-color" data-color="w"><i class="color-dot"></i>Белые</button>
          <button class="color-opt ${s.prefs.color === 'b' ? 'selected' : ''}" data-act="set-color" data-color="b"><i class="color-dot b"></i>Чёрные</button>
          <button class="color-opt ${s.prefs.color === 'random' ? 'selected' : ''}" data-act="set-color" data-color="random"><i class="color-dot random"></i>Случайно</button>
        </div>
        <button class="btn btn-primary play-cta" data-act="start-game">
          ${App.icon('play', 19)} Начать партию <span class="cta-sub">${tc.minutes ? tc.label : 'без часов'}</span>
        </button>
      </div>

      <div class="quick-grid">
        <button class="quick-card" data-act="start-local">
          <span class="qc-icon">${App.icon('users', 28)}</span>
          <span><span class="qc-title">Игра вдвоём</span><br><span class="qc-sub">На одном устройстве</span></span>
        </button>
      </div>
      </div>
    </div>`;
  };

  // Update the home screen selections in place instead of replacing the whole page.
  App.paintHomeChoices = function () {
    if (App.ui.tab !== 'home') return;
    const view = $('#view');
    const home = view && view.querySelector('.page');
    if (!home) return;
    const s = App.state;
    const tc = App.D.getTimeControl(s.prefs.timeControl);
    const bot = App.D.getBot(s.prefs.botId || s.prefs.botRating, s.prefs.processorRating);
    home.querySelectorAll('.time-chip').forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === tc.id);
    });
    const ctaSub = home.querySelector('.play-cta .cta-sub');
    if (ctaSub) ctaSub.textContent = tc.minutes ? tc.label : 'без часов';
    home.querySelectorAll('.color-opt').forEach((el) => {
      el.classList.toggle('selected', el.dataset.color === s.prefs.color);
    });
    const hero = home.querySelector('.home-hero');
    if (!hero) return;
    const avatar = hero.querySelector('.opp-avatar');
    if (avatar) avatar.innerHTML = App.botAvatar(bot);
    const name = hero.querySelector('.opp-name');
    if (name) name.textContent = bot.name;
    const rating = hero.querySelector('.opp-rating');
    if (rating) {
      rating.innerHTML = bot.isProcessor
        ? `${App.icon('cpu', 15)} Сложность ${bot.rating} ${App.crownsHTML(App.botCrowns(bot.id))}`
        : bot.isSpecial
          ? `${App.botRatingText(bot)} ${App.crownsHTML(App.botCrowns(bot.id))}`
          : `${bot.rating} ${App.flag(bot.country, 17)} ${App.crownsHTML(App.botCrowns(bot.id))}`;
    }
    const tag = hero.querySelector('.opp-tag');
    if (tag) tag.textContent = App.botTag(bot);
    const level = hero.querySelector('.bot-level-badge');
    if (level) {
      level.textContent = App.botLevelLabel(bot);
      level.classList.toggle('special', !!(bot.isProcessor || bot.isSpecial));
    }
  };

  /* ---------------- PUZZLES ---------------- */
  App.renderPuzzles = function () {
    const s = App.state;
    const total = App.D.PUZZLES.length;
    const solved = Object.values(s.stats.puzzleDone || {}).filter(Boolean).length;
    const rank = App.D.ratingRank(s.stats.puzzleRating);
    const next = s.stats.puzzleRating < 1200 ? 1200 : s.stats.puzzleRating < 1600 ? 1600 : s.stats.puzzleRating < 2000 ? 2000 : s.stats.puzzleRating < 2400 ? 2400 : 2800;
    const progress = Math.min(1, Math.max(0, (s.stats.puzzleRating - (next - 400)) / 400));
    const daily = App.getDailyPuzzle();
    const dailyDone = App.isDailyDone(daily);
    const cats = App.D.PUZZLE_CATEGORIES.map((c) => {
      const list = App.D.PUZZLES.filter((p) => p.category === c.id);
      const done = list.filter((p) => s.stats.puzzleDone && s.stats.puzzleDone[p.id]).length;
      return `<button class="cat-card" data-act="open-category" data-cat="${c.id}">
        <span class="cat-ico ${c.cls}">${App.icon(c.icon, 21)}</span>
        <span class="cat-title">${c.name}</span><br><span class="cat-sub">${done} из ${list.length} решено</span>
        <span class="cat-progress"><i style="width:${list.length ? Math.round(done / list.length * 100) : 0}%"></i></span>
      </button>`;
    }).join('');
    return `
    <div class="page puzzles-page">
      <section class="page-head">${App.U.heroIcon('puzzle')}<h1>Задачи</h1></section>
      <div class="card puzzle-hero">
        <div class="ph-top">
          <div>
            <div class="ph-label">Рейтинг задач</div>
            <div class="ph-rating">${s.stats.puzzleRating}</div>
            <div class="muted tiny" style="margin-top:4px">${rank}</div>
          </div>
          <div class="ph-right">
            <span class="pill" style="color:var(--gold)">${App.icon('flame', 14)} ${s.stats.streak} ${App.pluralDays(s.stats.streak)}</span>
            <span class="pill">${solved} / ${total} решено</span>
          </div>
        </div>
        <div class="rating-progress"><i style="width:${Math.round(progress * 100)}%"></i></div>
        <div class="ph-foot"><span>${next - 400} рейтинга</span><span>Следующий уровень: ${next}</span></div>
      </div>
      <div class="puzzles-cats">
        <div class="section-head"><h2>Категории</h2><span class="muted tiny">${total} задач офлайн</span></div>
        <div class="cat-grid">${cats}</div>
      </div>
      <div class="puzzles-daily">
        <div class="section-head"><h2>Задача дня</h2></div>
        <button class="daily-card ${dailyDone ? 'done' : ''}" data-act="open-daily">
          ${App.staticBoard(daily.fen)}
          <span class="dc-text"><span class="dc-title">${dailyDone ? 'Сегодняшняя задача решена' : 'Ежедневный вызов'}</span><span class="dc-sub">${dailyDone ? 'Новая задача появится завтра' : 'Ход ' + (daily.side === 'w' ? 'белых' : 'чёрных') + ' · рейтинг ' + daily.rating}</span></span>
          <span class="dc-btn">${App.icon(dailyDone ? 'check' : 'arrowRight', 17)}</span>
        </button>
      </div>
      <div class="home-footer-tip">${App.icon('bulb', 18)}<span>Ошибки снижают рейтинг, а точные решения повышают его. Подсказка поможет найти идею, но уменьшит награду.</span></div>
    </div>`;
  };

  /* ---------------- LESSONS ---------------- */
  App.lessonPathModel = function () {
    const LP = global.GambitLessonPath;
    if (!LP) return null;
    return LP.build({
      chapters: App.D.LESSON_CHAPTERS || [],
      getLessons: function (chapterId) {
        return App.D.getChapterLessons ? App.D.getChapterLessons(chapterId) : [];
      },
      isLessonDone: App.isLessonDone,
      isLessonUnlocked: App.isLessonUnlocked,
      isChapterUnlocked: App.isChapterUnlocked,
      gatePassed: App.gatePassed,
      target: App.currentTarget(),
      bonusByChapter: {
        mastery: [
          { bot: 'anna', name: 'Анна', rating: 1950 },
          { bot: 'alexander', name: 'Александр', rating: 2800 }
        ]
      }
    });
  };

  App.scrollLessonsToCurrent = function () {
    const node = $('.lp-node.is-current');
    if (!node) return;
    const top = node.getBoundingClientRect().top + window.scrollY;
    if (top <= window.innerHeight * 0.92) return;
    window.scrollTo(0, Math.max(0, top - window.innerHeight * 0.38));
  };

  App.renderLessons = function () {
    const chapters = App.D.LESSON_CHAPTERS || [];
    const model = App.lessonPathModel();
    const totals = model || { done: 0, total: 0, pct: 0, gatesPassed: 0, gatesTotal: 0, sections: [], complete: false };
    const target = App.currentTarget();
    const stats = (App.state && App.state.stats) || {};
    const streak = Math.max(0, Number(stats.streak) || 0);
    const pct = totals.pct || 0;
    const chapterIndex = target.chapter ? chapters.findIndex((c) => c.id === target.chapter.id) + 1 : 0;

    let targetAct = '';
    let targetIcon = 'trophy';
    let targetKicker = 'Курс завершён';
    let targetTitle = 'Все главы пройдены';
    let targetSub = 'Все уроки и экзамены сданы';
    let introTitle = 'Курс пройден!';
    let introText = 'Все уроки и экзамены позади. Пора играть партии.';
    if (target.type === 'lesson') {
      targetAct = `data-act="open-lesson" data-id="${target.lesson.id}"`;
      targetIcon = target.lesson.icon || 'book';
      targetKicker = `Глава ${chapterIndex} · ${target.chapter.short || target.chapter.title}`;
      targetTitle = target.lesson.title;
      targetSub = `${target.lesson.minutes} мин · ${target.lesson.goal || target.chapter.subtitle}`;
      introTitle = `Продолжим: «${target.lesson.title}»?`;
      introText = `${target.chapter.title} · ${target.lesson.minutes} мин`;
    } else if (target.type === 'gate') {
      targetAct = `data-act="open-exam" data-chapter="${target.chapter.id}"`;
      targetIcon = 'crown';
      targetKicker = `Экзамен · глава ${chapterIndex}`;
      targetTitle = `${target.gate.name} · ${target.gate.rating}`;
      targetSub = chapterIndex === chapters.length
        ? 'Победите бота, чтобы завершить курс'
        : 'Победите бота, чтобы открыть следующую главу';
      introTitle = `Остался экзамен: ${target.gate.name} ${target.gate.rating}`;
      introText = chapterIndex === chapters.length
        ? 'Победите бота, чтобы завершить курс.'
        : 'Победите бота, чтобы открыть следующую главу.';
    }

    const targetPiece = target.type === 'lesson' && global.GambitLessonPath
      ? global.GambitLessonPath.pieceForLesson(target.lesson)
      : null;
    const goMarkup = function (cls, withSub) {
      const tag = targetAct ? 'button' : 'div';
      const kicker = withSub ? targetKicker : (targetAct ? 'Продолжить обучение' : 'Курс завершён');
      const body = `<span class="lp-go-body"><small>${esc(kicker)}</small><b>${esc(targetTitle)}</b>${withSub ? `<span class="lp-go-sub">${esc(targetSub)}</span>` : ''}</span>`;
      return `<${tag} class="${cls}${targetAct ? '' : ' is-complete'}" ${targetAct}>` +
        `<span class="lp-go-ico">${targetPiece ? `<img class="lp-go-piece" src="${App.U.assetUrl(`img/pieces/classic/w${targetPiece}.png`)}" alt="" draggable="false">` : App.icon(targetIcon, 20)}</span>${body}` +
        `<span class="lp-go-arrow">${App.icon(targetAct ? 'arrowRight' : 'check', 18)}</span></${tag}>`;
    };

    const chapterArt = { basics: 'n', rules: 'k', 'first-mates': 'q', 'tactics-1': 'n', opening: 'b', 'strategy-1': 'r', endgame: 'k', 'tactics-2': 'n', 'strategy-2': 'q', mastery: 'k' };

    const requirement = function (section, index) {
      if (!section.unlocked) {
        const prev = chapters[index - 1];
        const prevSection = model.sections[index - 1];
        if (prevSection && !prevSection.unlocked) {
          return { icon: 'lock', text: `Откроется после главы «${prev.title}».` };
        }
        if (prevSection && !prevSection.allDone) {
          return { icon: 'lock', text: `Пройдите все уроки главы «${prev.title}» — ${prevSection.lessonsDone} из ${prevSection.lessonsTotal}.` };
        }
        if (prev && prev.gate && !(prevSection && prevSection.gatePassed)) {
          return { icon: 'lock', text: `Победите ${App.botCase(prev.gate.botId, 'acc', prev.gate.rating)} (${prev.gate.rating}) в экзамене главы «${prev.title}».` };
        }
        return { icon: 'lock', text: 'Глава пока закрыта.' };
      }
      if (section.complete) {
        return { icon: 'check', text: 'Глава пройдена. Уроки можно повторять в любое время.' };
      }
      if (section.allDone && section.gate && !section.gatePassed) {
        return { icon: 'crown', text: `Все уроки пройдены. Остался экзамен: ${section.gate.name} (${section.gate.rating}).` };
      }
      return { icon: 'bookOpen', text: section.subtitle || 'Доступно с самого начала.' };
    };

    const nodeHtml = function (node) {
      const isGate = node.kind === 'gate';
      const disabled = node.state === 'locked' ? ' disabled' : '';
      const act = isGate
        ? `data-act="open-exam" data-chapter="${node.chapterId}"`
        : `data-act="open-lesson" data-id="${node.id}"`;
      const main = isGate
        ? App.icon(node.state === 'passed' ? 'check' : 'crown', 30)
        : `<img class="lp-piece" src="${App.U.assetUrl(`img/pieces/classic/w${node.piece || 'p'}.png`)}" alt="" draggable="false">`;
      const badge = isGate
        ? (node.current || node.state === 'ready' ? App.icon('play', 10) : '')
        : node.state === 'locked' ? App.icon('lock', 10)
          : node.current || node.state === 'ready' ? App.icon('play', 10) : '';
      const label = isGate ? `Экзамен · ${node.name}` : node.title;
      const meta = isGate ? `${node.rating} · победите бота` : `${node.minutes} мин`;
      const caption = isGate && !node.current
        ? `<span class="lp-node-caption">${node.state === 'passed' ? 'Сдан' : 'Экзамен'}</span>`
        : '';
      return `<button class="lp-node lp-node-${node.kind} is-${node.state} lane-${node.lane}" style="left:${(node.x / 340 * 100).toFixed(3)}%;top:${node.y}px" ${act}${disabled} aria-label="${esc(node.aria)}">
        ${node.current ? `<span class="lp-now">${isGate ? 'Экзамен' : 'Сейчас'}</span>` : ''}
        <span class="lp-node-btn"><span class="lp-node-ico">${main}</span>${badge ? `<span class="lp-node-badge">${badge}</span>` : ''}</span>
        <span class="lp-node-tip"><b>${esc(label)}</b><small>${esc(meta)}</small></span>
        ${caption}
      </button>`;
    };

    const banner = function (section) {
      const pill = !section.unlocked
        ? `${App.icon('lock', 11)}<span>Закрыта</span>`
        : section.complete
          ? `${App.icon('check', 11)}<span>Пройдена</span>`
          : `<b>${section.lessonsDone}/${section.lessonsTotal}</b>`;
      const dots = section.nodes.filter((node) => node.kind === 'lesson')
        .map((node) => `<i class="is-${node.state}"></i>`).join('');
      return `<div class="lp-banner">
        <span class="lp-banner-num">${String(section.index + 1).padStart(2, '0')}</span>
        <div class="lp-banner-copy">
          <span class="lp-banner-kicker">${esc(section.level)} · ${section.lessonsTotal} уроков</span>
          <h3>${esc(section.title)}</h3>
          <div class="lp-dots">${dots}</div>
        </div>
        <span class="lp-banner-pill">${pill}</span>
      </div>`;
    };

    const sectionHtml = model ? model.sections.map(function (section, index) {
      const req = requirement(section, index);
      const state = !section.unlocked ? 'is-locked' : section.complete ? 'is-complete' : 'is-open';
      const art = `<img class="lp-chapter-art" src="${App.U.assetUrl(`img/pieces/classic/w${chapterArt[section.id] || 'p'}.png`)}" alt="" aria-hidden="true" draggable="false">`;
      const note = `<div class="lp-note ${section.unlocked ? '' : 'is-locked'}">${App.icon(req.icon, 13)}<span>${esc(req.text)}</span></div>`;
      let body = '';
      if (!section.unlocked) {
        body = `<div class="lp-locked-preview">
          <span class="lp-mini-node">${App.icon('lock', 11)}</span><i></i>
          <span class="lp-mini-node">${App.icon('lock', 11)}</span><i></i>
          <span class="lp-mini-node">${App.icon('lock', 11)}</span>
          <span class="lp-locked-text">${section.lessonsTotal} уроков${section.gate ? ' · экзамен' : ''}</span>
        </div>`;
      } else {
        const nodes = section.nodes.map(nodeHtml).join('');
        // Duolingo-style map: the nodes themselves trace the path. The model
        // still exposes segment geometry for tests, but no thick connector is
        // drawn between lessons.
        const bonus = section.bonus.length ? `<div class="lp-bonus">
          <span class="lp-bonus-label">${App.icon('star', 13)} Бонусные испытания</span>
          <div class="lp-bonus-row">${section.bonus.map(function (item) {
            return `<button class="lp-bonus-node" data-act="open-bonus-exam" data-bot="${item.bot}" aria-label="${esc(item.aria)}">
              <span class="lp-bonus-ico">${App.icon('star', 22)}</span>
              <span class="lp-bonus-body"><b>${esc(item.name)}</b><small>${item.rating}</small></span>
            </button>`;
          }).join('')}</div>
        </div>` : '';
        const doneLine = section.complete && index < model.sections.length - 1
          ? `<div class="lp-chapter-done">${App.icon('check', 14)}<span>Глава пройдена</span></div>`
          : '';
        body = `<div class="lp-track" style="height:${section.height}px">
          ${nodes}
        </div>${bonus}${doneLine}`;
      }
      return `<section class="lp-chapter tone-${section.tone} ${state}${section.active ? ' is-active' : ''} ${index % 2 ? 'art-left' : 'art-right'}" data-chapter="${section.id}">
        ${art}${banner(section)}${note}${body}
      </section>`;
    }).join('<div class="lp-sep" aria-hidden="true"><i></i><span>' + App.icon('chevronDown', 14) + '</span><i></i></div>') : '';

    const finish = model && model.complete ? `<div class="lp-finish">
      <span class="lp-finish-ico">${App.icon('trophy', 30)}</span>
      <div class="lp-finish-body"><b>Курс пройден!</b><p>${model.total} уроков и ${model.gatesTotal} экзаменов позади. Впереди — партии, задачи и разбор.</p></div>
      <button class="btn btn-primary btn-sm" data-act="tab" data-tab="home">Играть</button>
    </div>` : '';

    const introSegments = model ? model.sections.map(function (section) {
      return `<span class="lp-progress-seg tone-${section.tone}${section.active ? ' is-active' : ''}${section.complete ? ' is-complete' : ''}" title="Глава ${section.index + 1} · ${esc(section.title)}"><i style="width:${section.pct}%"></i></span>`;
    }).join('') : '';

    const intro = `<section class="lp-intro">
      <div class="lp-coach">
        <span class="lp-coach-av">${App.U.avatarSVG(App.D.AVATARS[8])}</span>
        <div class="lp-coach-bubble">
          <span class="lp-coach-kicker">Тренер · курс шахмат</span>
          <b>${esc(introTitle)}</b>
          <p>${esc(introText)}</p>
        </div>
      </div>
      <div class="lp-progress">
        <div class="lp-progress-top"><b>${totals.done}</b><span>/ ${totals.total} уроков</span><em>${pct}%</em></div>
        <div class="lp-segments">${introSegments}</div>
        <div class="lp-progress-meta">${totals.gatesPassed} из ${totals.gatesTotal} экзаменов · серия ${streak}</div>
        ${goMarkup('lp-go lp-intro-go', true)}
      </div>
    </section>`;

    const dock = `<div class="lp-dock">${targetAct
      ? `<button class="lp-dock-btn" ${targetAct}>
          <span class="lp-dock-ico">${targetPiece ? `<img class="lp-go-piece" src="${App.U.assetUrl(`img/pieces/classic/w${targetPiece}.png`)}" alt="" draggable="false">` : App.icon(targetIcon, 20)}</span>
          <span class="lp-dock-copy"><small>${target.type === 'gate' ? 'Экзамен' : 'Следующий урок'}</small><b>${esc(targetTitle)}</b></span>
          <span class="lp-dock-arrow">${App.icon('arrowRight', 18)}</span>
        </button>`
      : `<div class="lp-dock-btn is-complete"><span class="lp-dock-ico">${App.icon('trophy', 20)}</span><span class="lp-dock-copy"><small>Курс завершён</small><b>Все главы пройдены</b></span><span class="lp-dock-arrow">${App.icon('check', 18)}</span></div>`}</div>`;

    return `
    <div class="page lessons-page">
      <section class="page-head">${App.U.heroIcon('cap')}<h1>Уроки</h1><span class="lp-head-pill">${chapters.length} глав</span></section>
      ${intro}
      <div class="lp-path">${sectionHtml}${finish}</div>
      ${dock}
    </div>`;
  };

  App.paintLessonPath = function () { /* the path is rendered in markup; setTab scrolls the current node into view */ };

  /* ---------------- MORE ---------------- */
  App.renderMore = function () {
    const s = App.state;
    const games = s.stats.games || 0;
    const winrate = games ? Math.round(s.stats.wins / games * 100) : 0;
    const lessonsDone = App.lessonTotals().done;
    const puzzlesDone = Object.values(s.stats.puzzleDone || {}).filter(Boolean).length;
    return `
    <div class="page">
      <section class="page-head">${App.U.heroIcon('stats')}<h1>Ещё</h1></section>
      <div class="card profile-card">
        <span class="pc-av">${App.playerAvatar()}</span>
        <span>
          <span class="pc-name">${esc(s.profile.name)}</span>
          <span class="pc-sub">${App.flag(s.profile.country, 16)} ${esc(App.D.ratingRank(s.stats.rating))} · ${s.stats.rating}</span>
        </span>
        <button class="icon-btn pc-edit" data-act="edit-profile" aria-label="Изменить профиль">${App.icon('edit', 18)}</button>
      </div>

      <div class="stat-grid">
        <div class="stat-tile"><span class="st-k">${App.icon('chart', 12)} Партии</span><span class="st-v">${games}</span><span class="st-sub">${s.stats.wins} побед · ${s.stats.draws} ничьих</span></div>
        <div class="stat-tile accent"><span class="st-k">${App.icon('trophy', 12)} Рейтинг</span><span class="st-v">${s.stats.rating}</span><span class="st-sub">${esc(App.D.ratingRank(s.stats.rating))}</span></div>
        <div class="stat-tile"><span class="st-k">${App.icon('puzzle', 12)} Задачи</span><span class="st-v">${s.stats.puzzlesSolved}</span><span class="st-sub">${s.stats.puzzleRating} рейтинг</span></div>
        <div class="stat-tile"><span class="st-k">${App.icon('cap', 12)} Уроки</span><span class="st-v">${lessonsDone}<span style="font-size:12px;color:var(--muted)">/${App.D.LESSONS.length}</span></span><span class="st-sub">${puzzlesDone}/${App.D.PUZZLES.length} задач</span></div>
      </div>

      <div class="card chart-card">
        <div class="chart-head"><span class="ch-t">Рейтинг за последние партии</span><span class="ch-r">${winrate}% побед</span></div>
        <div id="ratingChart"></div>
      </div>

      <div class="menu-list">
        <button class="menu-row" data-act="open-settings"><span class="mr-ico">${App.icon('gear', 17)}</span><span class="mr-t">Настройки</span><span class="mr-v">${App.D.TIME_CONTROLS.find(t => t.id === s.prefs.timeControl) ? '' : ''}${s.settings.sound ? 'звук вкл.' : 'звук выкл.'}</span>${App.icon('chevron', 16, 'chev')}</button>
        <button class="menu-row" data-act="open-appearance"><span class="mr-ico">${App.icon('palette', 17)}</span><span class="mr-t">Оформление</span><span class="mr-v">${(App.themes().find((t) => t.id === s.settings.theme) || { name: 'Зелёная' }).name}</span>${App.icon('chevron', 16, 'chev')}</button>
        <button class="menu-row" data-act="export-pgn"><span class="mr-ico">${App.icon('share', 17)}</span><span class="mr-t">Поделиться последней партией</span><span class="mr-v">PGN</span>${App.icon('chevron', 16, 'chev')}</button>
        <button class="menu-row" data-act="save-last-pgn"><span class="mr-ico">${App.icon('download', 17)}</span><span class="mr-t">Сохранить последнюю партию</span><span class="mr-v">PGN</span>${App.icon('chevron', 16, 'chev')}</button>
        <button class="menu-row" data-act="open-about"><span class="mr-ico">${App.icon('info', 17)}</span><span class="mr-t">Об игре</span><span class="mr-v">${App.version}</span>${App.icon('chevron', 16, 'chev')}</button>
      </div>
    </div>`;
  };

  App.paintChart = function () {
    const host = $('#ratingChart');
    if (!host) return;
    const s = App.state;
    const hist = (s.stats.history || []).slice(-24);
    const startRating = s.stats.rating - hist.reduce((a, x) => a + (x.delta || 0), 0);
    const vals = [startRating].concat(hist.map((h) => h.rating));
    const W = 320, H = 98, pad = 4;
    const min = Math.min.apply(null, vals) - 15, max = Math.max.apply(null, vals) + 15;
    const span = Math.max(40, max - min);
    const pts = vals.map((v, i) => {
      const x = vals.length === 1 ? W / 2 : pad + i * ((W - pad * 2) / (vals.length - 1));
      const y = H - pad - ((v - min) / span) * (H - pad * 2);
      return [x, y];
    });
    let d = '';
    pts.forEach((p, i) => {
      if (!i) d += `M ${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
      else {
        const prev = pts[i - 1];
        const cx = (prev[0] + p[0]) / 2;
        d += ` C ${cx.toFixed(1)} ${prev[1].toFixed(1)}, ${cx.toFixed(1)} ${p[1].toFixed(1)}, ${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
      }
    });
    const area = d + ` L ${pts[pts.length - 1][0]} ${H} L ${pts[0][0]} ${H} Z`;
    const last = vals[vals.length - 1];
    host.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <defs><linearGradient id="areaG" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3c94cf" stop-opacity=".55"/><stop offset="1" stop-color="#3c94cf" stop-opacity="0"/></linearGradient></defs>
        <path d="${area}" fill="url(#areaG)"/>
        <path d="${d}" fill="none" stroke="#4aa8df" stroke-width="2" stroke-linecap="round"/>
        ${pts.map((p, i) => i === pts.length - 1 ? `<circle cx="${p[0]}" cy="${p[1]}" r="3.3" fill="#f3f1e9" stroke="#4aa8df" stroke-width="2"/>` : '').join('')}
      </svg>
      <div class="chart-labels"><span>${min + 15}</span><span style="color:var(--text)">${last}</span><span>${max - 15}</span></div>`;
  };

  App.getDailyPuzzle = function () {
    const list = App.D.PUZZLES;
    if (!list.length) return null;
    // Rotate at local midnight, not at 03:00 Moscow time (UTC midnight).
    const idx = ((App.dayNumber() % list.length) + list.length) % list.length;
    return list[idx];
  };

  App.isDailyDone = function (puzzle) {
    const d = App.state && App.state.daily;
    if (!d || !d.done || d.key !== App.todayKey()) return false;
    // puzzleId was added in 1.0.4. Old saves without it are still accepted.
    if (puzzle && d.puzzleId && d.puzzleId !== puzzle.id) return false;
    return true;
  };

  // Re-render the tab when the calendar day changes while the app is open.
  // If a puzzle/game screen is on top, remember it and refresh after it closes.
  App.refreshDay = function () {
    if (!App.state) return false;
    const today = App.todayKey();
    if (!App._dayKey) { App._dayKey = today; return false; }
    if (App._dayKey === today) return false;
    App._dayKey = today;
    App.updateChrome();
    if (App.ui.screens.length) {
      App._dayDirty = true;
      return true;
    }
    App._dayDirty = false;
    if (App.ui.booted && (App.ui.tab === 'home' || App.ui.tab === 'puzzles')) {
      App.setTab(App.ui.tab, { keepScroll: true });
    }
    return true;
  };

  App.flushDay = function () {
    if (!App._dayDirty || App.ui.screens.length) return;
    App._dayDirty = false;
    App.updateChrome();
    if (App.ui.booted && (App.ui.tab === 'home' || App.ui.tab === 'puzzles')) {
      App.setTab(App.ui.tab, { keepScroll: true });
    }
  };

  App.staticBoard = function (fen, extra) {
    try {
      const c = new App.C.Chess(fen);
      let html = `<span class="static-board ${extra || ''}" aria-hidden="true">`;
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const p = c.board[f + r * 16];
          html += `<i class="${(r + f) % 2 === 0 ? 'l' : 'd'}">${p ? App.U.pieceSVG('pnbrqk'[(p & 7) - 1], p >= 8 ? 'b' : 'w') : ''}</i>`;
        }
      }
      return html + '</span>';
    } catch (e) { return '<span class="static-board"></span>'; }
  };

  /* ---------------- LAYERS ---------------- */
  App.pauseLayers = 0;
  App.openScreen = function (html, opts) {
    const opts2 = opts || {};
    const wrap = document.createElement('div');
    wrap.innerHTML = html.trim();
    const el = wrap.firstElementChild;
    $('#screens').appendChild(el);
    const handle = {
      el, opts: opts2,
      close(immediate) {
        if (el.dataset.closed) return;
        el.dataset.closed = '1';
        if (opts2.onClose) { try { opts2.onClose(); } catch (e) { console.warn(e); } }
        // Closing a lesson screen by any route must drop its session refs,
        // otherwise refreshOpenBoards() can touch a detached board.
        [App._lesson, App.ui.activeLesson].forEach((lesson) => {
          if (!lesson || lesson.screen !== handle) return;
          lesson.active = false;
          lesson.screen = null;
          if (App._lesson === lesson) App._lesson = null;
          if (App.ui.activeLesson === lesson) App.ui.activeLesson = null;
        });
        if (App.ui.activePuzzle && App.ui.activePuzzle.screen === handle) {
          App.ui.activePuzzle.active = false;
          App.ui.activePuzzle.screen = null;
          App.ui.activePuzzle = null;
        }
        const idx = App.ui.screens.indexOf(handle);
        if (idx >= 0) App.ui.screens.splice(idx, 1);
        if (immediate) el.remove();
        else {
          el.classList.add('closing');
          setTimeout(() => el.remove(), 220);
        }
        if (!App.ui.screens.length) {
          if (!App._routeApplying) App.routePath(App.tabRoutePath(App.ui.tab), true);
          // The tab underneath stays mounted while a game/analysis screen is
          // open. Refresh it after the last screen closes, otherwise Home can
          // keep a stale "Партия не закончена" card for a game that has just
          // been finished and analyzed. Skip if another screen replaced it or
          // the tab was already re-rendered explicitly.
          const homeStamp = App.ui.homeStamp;
          setTimeout(() => {
            App.flushDay();
            if (!App.ui.booted || App.ui.tab !== 'home' || App.ui.screens.length || App.ui.layers.length) return;
            if (App.ui.homeStamp !== homeStamp) return;
            App.setTab('home', { keepScroll: true });
          }, 0);
        }
      }
    };
    App.ui.screens.push(handle);
    App.updateKeepScreen();
    if (opts2.onMount) setTimeout(() => { try { opts2.onMount(el, handle); } catch (e) { console.warn(e); } }, 0);
    return handle;
  };

  App.closeScreen = function (immediate) {
    const top = App.ui.screens[App.ui.screens.length - 1];
    if (top) {
      if (top.opts && top.opts.onBack) top.opts.onBack(top);
      else top.close(immediate);
      return true;
    }
    return false;
  };

  function attachSheetDrag(panel, backdrop, handle) {
    const grab = panel.querySelector('.sheet-handle');
    if (!grab) return;
    let drag = null;
    let springTimer = 0;
    const clearSpring = () => {
      if (springTimer) { clearTimeout(springTimer); springTimer = 0; }
    };
    const clearStyles = () => {
      panel.style.transition = '';
      panel.style.transform = '';
      panel.style.willChange = '';
      panel.style.removeProperty('--sheet-close-from');
      backdrop.style.transition = '';
      backdrop.style.opacity = '';
    };
    const springBack = () => {
      panel.classList.remove('dragging');
      panel.style.removeProperty('--sheet-close-from');
      panel.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
      panel.style.transform = 'translate(-50%, 0)';
      backdrop.style.transition = 'opacity .22s ease';
      backdrop.style.opacity = '1';
      clearSpring();
      springTimer = setTimeout(() => { springTimer = 0; clearStyles(); }, 240);
    };
    const end = (event) => {
      if (!drag || (event && event.pointerId !== drag.id)) return;
      const d = drag;
      drag = null;
      try { grab.releasePointerCapture(d.id); } catch (e) {}
      if (!d.moved) return;
      if (event && event.type === 'pointerup' && Number.isFinite(event.clientY)) {
        const raw = event.clientY - d.startY;
        d.dy = raw > 0 ? raw : raw * 0.18;
      }
      const h = panel.getBoundingClientRect().height || 1;
      const threshold = Math.min(140, Math.max(80, h * 0.2));
      const vy = performance.now() - d.lastAt > 120 ? 0 : d.vy;
      const shouldClose = d.dy > threshold || (vy > 0.7 && d.dy > 48);
      panel.classList.remove('dragging');
      if (shouldClose) {
        panel.style.setProperty('--sheet-close-from', Math.max(0, d.dy).toFixed(1) + 'px');
        handle.close();
      } else {
        springBack();
      }
    };
    grab.addEventListener('pointerdown', (event) => {
      if (handle.closed || panel.classList.contains('closing')) return;
      if (event.button !== undefined && event.button !== 0) return;
      clearSpring();
      panel.style.removeProperty('--sheet-close-from');
      drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, lastY: event.clientY, lastAt: performance.now(), vy: 0, dy: 0, moved: false };
      try { grab.setPointerCapture(event.pointerId); } catch (e) {}
      event.preventDefault();
    });
    grab.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const now = performance.now();
      const raw = event.clientY - drag.startY;
      const dx = event.clientX - drag.startX;
      if (!drag.moved) {
        if (Math.abs(raw) < 4) return;
        // Let a horizontal gesture fall through instead of moving the sheet.
        if (Math.abs(dx) > Math.abs(raw) && Math.abs(raw) < 12) return;
        drag.moved = true;
        panel.classList.add('dragging');
        panel.style.animation = 'none';
        panel.style.transition = 'none';
        panel.style.willChange = 'transform';
        backdrop.style.animation = 'none';
        backdrop.style.transition = 'none';
        backdrop.style.opacity = '1';
      }
      const dt = Math.max(1, now - drag.lastAt);
      drag.vy = (event.clientY - drag.lastY) / dt;
      drag.lastY = event.clientY;
      drag.lastAt = now;
      drag.dy = raw > 0 ? raw : raw * 0.18;
      const h = panel.getBoundingClientRect().height || 1;
      const y = Math.max(-14, drag.dy);
      panel.style.transform = `translate(-50%, ${y.toFixed(1)}px)`;
      backdrop.style.opacity = String(Math.max(0, 1 - Math.max(0, drag.dy) / (h * 1.2)));
      event.preventDefault();
    });
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);
    grab.addEventListener('lostpointercapture', end);
    handle.cancelDrag = () => {
      if (drag) {
        try { grab.releasePointerCapture(drag.id); } catch (e) {}
        drag = null;
      }
      clearSpring();
      panel.classList.remove('dragging');
    };
  }

  // A touch drag inside an open sheet/modal must not scroll the page behind
  // it. Native scrolling is kept only for an actually scrollable container
  // inside the layer (the sheet body, a country list, etc.).
  document.addEventListener('touchmove', (event) => {
    if (!App.ui.layers.length) return;
    let el = event.target;
    if (el && el.nodeType !== 1) el = el.parentElement;
    while (el && el !== document.body) {
      const style = getComputedStyle(el);
      const scrollable = (style.overflowY === 'auto' || style.overflowY === 'scroll')
        && el.scrollHeight > el.clientHeight + 1;
      if (scrollable) return;
      el = el.parentElement;
    }
    if (event.cancelable) event.preventDefault();
  }, { passive: false });

  App.showLayer = function (opts) {
    const o = opts || {};
    const backdrop = document.createElement('div');
    backdrop.className = 'overlay-backdrop';
    document.getElementById('modal-root').appendChild(backdrop);
    // A layer can open from a pointerup (for example tap-to-move promotion).
    // The browser then emits a synthetic click at the same spot, which would
    // land on the freshly mounted backdrop and instantly dismiss the dialog.
    // Arm the backdrop only on the next real press.
    const removeArmListeners = () => {
      document.removeEventListener('pointerdown', armBackdrop, true);
    };
    const armBackdrop = () => {
      if (o.backdropClose !== false) backdrop.dataset.act = 'close-top';
      removeArmListeners();
    };
    document.addEventListener('pointerdown', armBackdrop, true);
    let panel;
    if (o.sheet) {
      panel = document.createElement('div');
      panel.className = 'sheet';
      panel.innerHTML = `<div class="sheet-handle"></div>
        <div class="sheet-head"><span class="sheet-title">${o.title || ''}</span><button class="icon-btn" data-act="close-top" aria-label="Закрыть">${App.icon('close', 18)}</button></div>
        <div class="sheet-body">${o.body || ''}</div>`;
    } else {
      panel = document.createElement('div');
      panel.className = 'modal' + (o.panelClass ? ' ' + o.panelClass : '');
      panel.innerHTML = (o.closable === false ? '' : `<button class="modal-x" data-act="close-top" aria-label="Закрыть">${App.icon('close', 18)}</button>`) + (o.body || '');
    }
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', o.ariaLabel || o.title || (o.sheet ? 'Меню' : 'Диалог'));
    document.getElementById('modal-root').appendChild(panel);
    const handle = {
      backdrop, panel, opts: o,
      close() {
        if (handle.closed) return;
        handle.closed = true;
        if (handle.cancelDrag) handle.cancelDrag();
        removeArmListeners();
        const idx = App.ui.layers.indexOf(handle);
        if (idx >= 0) App.ui.layers.splice(idx, 1);
        backdrop.remove();
        if (o.sheet) {
          // Start the close animation from wherever the sheet currently is.
          // This keeps a half-open, springing or dragged sheet from jumping.
          if (!panel.style.getPropertyValue('--sheet-close-from')) {
            const tf = getComputedStyle(panel).transform;
            const match = tf && tf !== 'none' ? tf.match(/matrix\(([^)]+)\)/) : null;
            const parts = match ? match[1].split(',').map(Number) : [];
            const y = Math.max(0, parts[5] || 0);
            if (y > 0.5) panel.style.setProperty('--sheet-close-from', y.toFixed(1) + 'px');
          }
          panel.style.animation = '';
          panel.classList.add('closing');
          setTimeout(() => panel.remove(), 220);
        } else panel.remove();
        if (o.onClose) o.onClose();
      }
    };
    App.ui.layers.push(handle);
    if (o.sheet) attachSheetDrag(panel, backdrop, handle);
    if (o.onMount) setTimeout(() => { try { o.onMount(panel, handle); } catch (e) { console.warn(e); } }, 0);
    return handle;
  };
  App.showSheet = function (opts) { return App.showLayer(Object.assign({}, opts, { sheet: true })); };
  App.showModal = function (opts) { return App.showLayer(Object.assign({}, opts, { sheet: false })); };

  App.closeTopLayer = function () {
    const layer = App.ui.layers[App.ui.layers.length - 1];
    if (layer) { layer.close(); return true; }
    return false;
  };

  App.back = function () {
    if (App.closeTopLayer()) return true;
    if (App.closeScreen()) return true;
    if (App.ui.tab !== 'home') { App.setTab('home'); return true; }
    return false;
  };
  global.appBack = function () { return App.back(); };

  App.backgroundPause = function () {
    const game = App.ui.gameScreen;
    if (game && game.suspendForBackground) game.suspendForBackground();
  };
  App.backgroundResume = function () {
    const game = App.ui.gameScreen;
    if (game && game.resumeFromBackground) game.resumeFromBackground();
  };
  global.appPause = function () {
    App.syncNotifications();
    App.backgroundPause();
  };
  global.appResume = function () { App.backgroundResume(); };

  App.confirm = function (opts) {
    const o = opts || {};
    return App.showModal({
      closable: true,
      body: `<div style="text-align:center">
        <div class="result-icon ${o.tone || ''}" style="width:64px;height:64px;border-radius:20px;margin-bottom:12px">${App.icon(o.icon || 'info', 34)}</div>
        <h3 style="text-align:center">${esc(o.title || 'Подтвердите действие')}</h3>
        <p style="text-align:center">${esc(o.text || '')}</p>
      </div>
      <div class="modal-actions">
        ${o.cancel === false ? '' : `<button class="btn btn-ghost btn-sm" data-act="close-top">${esc(o.cancelText || 'Отмена')}</button>`}
        <button class="btn ${o.danger ? 'btn-danger' : 'btn-primary'} btn-sm" data-act="confirm-ok">${esc(o.confirmText || 'Продолжить')}</button>
      </div>`,
      onMount: (panel, handle) => {
        const btn = panel.querySelector('[data-act="confirm-ok"]');
        btn.addEventListener('click', () => {
          handle.close();
          if (o.onConfirm) o.onConfirm();
        }, { once: true });
      },
      onClose: o.onClose
    });
  };

  App.updateKeepScreen = function () {
    const on = App.ui.screens.length > 0;
    try {
      if (global.GambitNative && GambitNative.setKeepScreenOn) GambitNative.setKeepScreenOn(on);
    } catch (e) {}
  };

  /* ---------------- SHEETS: BOTS, PROFILE, SETTINGS ---------------- */
  App.openBotPicker = function () {
    const initialBot = App.D.BOTS.find((b) => b.id === App.state.prefs.botId);
    const draft = {
      botId: initialBot ? initialBot.id : 'sofia',
      processorRating: App.D.normalizeCpuRating(App.state.prefs.processorRating)
    };
    App.ui.botPickerDraft = draft;
    const tierIds = ['beginner', 'intermediate', 'advanced'];
    let tier = initialBot && tierIds.includes(initialBot.tier) ? initialBot.tier : 'beginner';
    const selectId = (id) => {
      if (id === 'processor') {
        draft.botId = 'processor';
      } else {
        const b = App.D.BOTS.find((x) => x.id === id) || App.D.BOTS[0];
        draft.botId = b.id;
      }
      App.haptic(8);
      App.confirmBot();
    };
    const render = (panel) => {
      const body = panel.querySelector('.bot-picker-body');
      const cpu = App.D.normalizeCpuRating(draft.processorRating);
      const selected = draft.botId;
      const cpuBot = App.D.getBot('processor', cpu);
      const mittensBot = App.D.getBot('mittens');
      const list = App.D.BOTS.filter((b) => !b.isProcessor && !b.isSpecial && b.tier === tier);
      body.innerHTML = `
        <div class="mini-label" style="margin-top:12px">Особый бот</div>
        <div class="cpu-picker ${selected === 'mittens' ? 'selected' : ''}" id="mittensPicker">
          <button class="cpu-picker-head" id="mittensSelect">
            <span class="cpu-av">${App.botAvatar(mittensBot)}</span>
            <span class="cpu-info">
              <span class="cpu-name">${esc(mittensBot.name)}</span>
              <span class="cpu-sub">20 ходов слабый → Патрисия</span>
              <span class="cpu-crowns">${App.crownsHTML(App.botCrowns(mittensBot.id))}</span>
            </span>
            <span class="cpu-badge">300→2800</span>
          </button>
        </div>
        <div class="mini-label" style="margin-top:16px">Настраиваемый движок</div>
        <div class="cpu-picker ${selected === 'processor' ? 'selected' : ''}" id="cpuPicker">
          <button class="cpu-picker-head" id="cpuSelect">
            <span class="cpu-av">${App.botAvatar(cpuBot)}</span>
            <span class="cpu-info">
              <span class="cpu-name">${esc(cpuBot.name)}</span>
              <span class="cpu-sub">Своя сложность от 600 до 2800</span>
              <span class="cpu-crowns">${App.crownsHTML(App.botCrowns('processor'))}</span>
            </span>
            <span class="cpu-badge">${cpu}</span>
          </button>
          <div class="cpu-slider-wrap">
            <div class="cpu-slider-head"><span>Сложность</span><b id="cpuRatingLabel">${cpu}</b></div>
            <input class="cpu-range" id="cpuRange" type="range" min="${App.D.CPU_MIN}" max="${App.D.CPU_MAX}" step="100" value="${cpu}" aria-label="Сложность движка">
            <div class="cpu-scale"><span>Новичок</span><span>Средний</span><span>Мастер</span></div>
          </div>
        </div>
        <div class="mini-label" style="margin-top:16px">Люди</div>
        <div class="seg" style="margin-top:8px">
          ${[['beginner', 'Новички'], ['intermediate', 'Средние'], ['advanced', 'Продвинутые']].map(([id, label]) => `<button class="${tier === id ? 'active' : ''}" data-tier="${id}">${label}</button>`).join('')}
        </div>
        <div class="bot-grid">${list.map((b) => `
          <button class="bot-tile ${selected === b.id ? 'selected' : ''}" data-id="${b.id}">
            <span class="bt-av">${App.botAvatar(b)}</span>
            <span class="bt-name">${esc(b.name)}</span>
            <span class="bt-rating">${b.rating} ${App.flag(b.country, 12)}</span>
            <span class="bt-crowns">${App.crownsHTML(App.botCrowns(b.id))}</span>
          </button>`).join('')}</div>`;
      body.querySelectorAll('[data-tier]').forEach((el) => el.addEventListener('click', () => { tier = el.dataset.tier; render(panel); }));
      body.querySelectorAll('.bot-tile').forEach((el) => el.addEventListener('click', () => selectId(el.dataset.id)));
      const cpuEl = body.querySelector('#cpuPicker');
      const mittensEl = body.querySelector('#mittensPicker');
      const range = body.querySelector('#cpuRange');
      const paintRange = (value) => {
        const v = App.D.normalizeCpuRating(value);
        draft.processorRating = v;
        draft.botId = 'processor';
        body.querySelector('#cpuRatingLabel').textContent = v;
        body.querySelector('.cpu-badge').textContent = v;
        cpuEl.classList.add('selected');
        if (mittensEl) mittensEl.classList.remove('selected');
        body.querySelectorAll('.bot-tile').forEach((el) => el.classList.remove('selected'));
      };
      body.querySelector('#cpuSelect').addEventListener('click', () => selectId('processor'));
      const mittensSelect = body.querySelector('#mittensSelect');
      if (mittensSelect) mittensSelect.addEventListener('click', () => selectId('mittens'));
      range.addEventListener('input', () => paintRange(range.value));
      range.addEventListener('change', () => { paintRange(range.value); App.haptic(6); App.confirmBot(true); });
    };
    const sheet = App.showSheet({
      title: 'Выберите соперника',
      body: `<div class="bot-picker-body"></div>`,
      onMount: (panel) => render(panel),
      onClose: () => {
        if (App.ui.botPickerDraft === draft) App.ui.botPickerDraft = null;
        App.paintHomeChoices();
      }
    });
    return sheet;
  };

  App.confirmBot = function (keepOpen) {
    const s = App.state;
    const draft = App.ui.botPickerDraft;
    if (draft && draft.botId === 'processor') {
      s.prefs.processorRating = App.D.normalizeCpuRating(draft.processorRating);
      s.prefs.botId = 'processor';
      s.prefs.botRating = s.prefs.processorRating;
    } else if (draft) {
      const b = App.D.BOTS.find((x) => x.id === draft.botId)
        || App.D.BOTS.find((x) => x.id === 'sofia') || App.D.BOTS[0];
      s.prefs.botId = b.id;
      s.prefs.botRating = b.rating;
    } else {
      s.prefs.processorRating = App.D.normalizeCpuRating(s.prefs.processorRating);
    }
    const b = App.D.getBot(s.prefs.botId || s.prefs.botRating, s.prefs.processorRating);
    s.prefs.botId = b.id;
    s.prefs.botRating = b.rating;
    App.save();
    if (!keepOpen) App.closeTopLayer();
    App.paintHomeChoices();
    if (!keepOpen) App.toast(b.isProcessor ? `Соперник: ${b.name} · сложность ${b.rating}` : b.isSpecial ? `Соперник: ${b.name} · 300 → 2800` : `Соперник: ${b.name} (${b.rating})`);
  };

  App.openProfile = function () {
    const p = App.state.profile;
    let avatar = p.avatar;
    let country = p.country;
    const sheet = App.showSheet({
      title: 'Профиль',
      body: `
        <div class="profile-edit">
          <div class="pe-head"><span class="pe-avatar" id="peAvatar">${App.U.avatarSVG(App.D.AVATARS[avatar])}</span>
            <div><div class="mini-label">Имя игрока</div><input class="text-input" id="peName" maxlength="18" value="${esc(p.name)}" placeholder="Ваше имя"></div>
          </div>
          <div class="mini-label" style="margin-top:16px">Аватар</div>
          <div class="avatar-grid">${App.D.AVATARS.map((a, i) => `<button class="avatar-choice ${i === avatar ? 'selected' : ''}" data-avatar="${i}">${App.U.avatarSVG(a)}</button>`).join('')}</div>
          <div class="mini-label" style="margin-top:16px">Страна</div>
          <input class="text-input country-search" id="peCountrySearch" type="search" autocomplete="off" placeholder="Найти страну" aria-label="Поиск страны">
          <div class="country-grid" id="peCountryGrid">
            ${App.D.COUNTRIES.map((c) => `<button class="country-choice ${c.code === country ? 'selected' : ''}" data-country="${c.code}" data-search="${esc((c.name + ' ' + c.code).toLowerCase())}">${App.flag(c.code, 20)}<span>${esc(c.name)}</span></button>`).join('')}
            <div class="country-empty" id="peCountryEmpty" hidden>Страна не найдена</div>
          </div>
          <button class="btn btn-primary" style="margin-top:16px" id="saveProfile">Сохранить</button>
        </div>`,
      onMount: (panel, handle) => {
        panel.querySelectorAll('[data-avatar]').forEach((el) => el.addEventListener('click', () => {
          avatar = parseInt(el.dataset.avatar, 10);
          panel.querySelector('#peAvatar').innerHTML = App.U.avatarSVG(App.D.AVATARS[avatar]);
          panel.querySelectorAll('[data-avatar]').forEach((x) => x.classList.toggle('selected', x === el));
        }));
        const countryGrid = panel.querySelector('#peCountryGrid');
        const countrySearch = panel.querySelector('#peCountrySearch');
        const countryEmpty = panel.querySelector('#peCountryEmpty');
        const selectedCountry = countryGrid.querySelector('.country-choice.selected');
        if (selectedCountry) {
          const revealSelected = () => {
            const gridRect = countryGrid.getBoundingClientRect();
            const selectedRect = selectedCountry.getBoundingClientRect();
            countryGrid.scrollTop += selectedRect.top - gridRect.top - 8;
          };
          revealSelected();
          requestAnimationFrame(revealSelected);
        }
        countrySearch.addEventListener('input', () => {
          const q = countrySearch.value.trim().toLowerCase().replace(/ё/g, 'е');
          let visible = 0;
          countryGrid.querySelectorAll('[data-country]').forEach((el) => {
            const show = !q || (el.dataset.search || '').replace(/ё/g, 'е').includes(q);
            el.hidden = !show;
            if (show) visible += 1;
          });
          countryEmpty.hidden = visible > 0;
          countryGrid.scrollTop = 0;
        });
        panel.querySelectorAll('[data-country]').forEach((el) => el.addEventListener('click', () => {
          country = el.dataset.country;
          panel.querySelectorAll('[data-country]').forEach((x) => x.classList.toggle('selected', x === el));
        }));
        panel.querySelector('#saveProfile').addEventListener('click', () => {
          const name = panel.querySelector('#peName').value.trim().slice(0, 18) || 'Игрок';
          App.state.profile.name = name;
          App.state.profile.avatar = avatar;
          App.state.profile.country = country;
          App.save();
          App.syncNotifications();
          handle.close();
          App.updateChrome();
          App.setTab(App.ui.tab, { keepScroll: true });
          App.toast('Профиль сохранён', 'green');
        });
      }
    });
    return sheet;
  };

  App.openSettings = function () {
    const s = App.state;
    const toggleRow = (key, label, icon) => `
      <div class="menu-row" style="cursor:default">
        <span class="mr-ico">${App.icon(icon, 17)}</span><span class="mr-t">${label}</span>
        <button class="toggle ${s.settings[key] ? 'on' : ''}" data-act="toggle-setting" data-key="${key}" aria-label="${label}"></button>
      </div>`;
    App.showSheet({
      title: 'Настройки',
      body: `
        <div class="setting-group" style="padding:0">
          ${toggleRow('sound', 'Звуки ходов', 'sound')}
          ${toggleRow('haptics', 'Вибрация', 'edit')}
          ${toggleRow('notifications', 'Напоминания о серии', 'bell')}
          ${toggleRow('coords', 'Координаты на доске', 'board')}
          ${toggleRow('showLegal', 'Показывать возможные ходы', 'eye')}
          ${toggleRow('autoFlipLocal', 'Переворачивать доску в игре вдвоём', 'refresh')}
          ${toggleRow('animate', 'Анимация ходов', 'play')}
          ${toggleRow('confetti', 'Эффекты победы', 'star')}
        </div>
        <p class="tiny muted" style="margin:7px 2px 0;line-height:1.45">Если серия под угрозой, напоминания приходят чаще и становятся настойчивее. Отключаются здесь.</p>
        <button class="btn btn-secondary btn-sm" data-act="preview-notification" style="margin:6px 0 12px">Проверить уведомление</button>
        <div class="mini-label" style="margin-top:14px">Устройства</div>
        <div class="setting-group" style="padding:0;margin-bottom:12px">
          <button class="menu-row" data-act="wear-sync" style="border:0;background:transparent;color:inherit">
            <span class="mr-ico">${App.icon('refresh', 17)}</span>
            <span class="mr-t">Синхронизация с часами</span>
            <span class="mr-v" data-wear-sync-status>${global.GambitSync ? GambitSync.statusLabel() : 'Android'}</span>
            ${App.icon('chevron', 16, 'chev')}
          </button>
        </div>
        <p class="tiny muted" style="margin:0 2px 12px;line-height:1.45">Партии, рейтинг, профиль и настройки сохраняются на телефоне и часах через Google Play. Нажмите, чтобы синхронизировать сейчас.</p>
        <div class="mini-label" style="margin-top:14px">Разбор партии</div>
        <div class="setting-group" style="padding:0">
          ${toggleRow('analysisBestArrows', 'Стрелка лучшего хода (зелёная)', 'eye')}
          ${toggleRow('analysisThreatArrows', 'Стрелки угроз (красные)', 'target')}
        </div>
        <p class="tiny muted" style="margin:7px 2px 0;line-height:1.45">Стрелки пересчитываются для каждой позиции при разборе партии.</p>
        <button class="btn btn-danger btn-sm" data-act="reset-progress" style="margin:6px 0 12px">Сбросить весь прогресс</button>
        <p class="tiny muted" style="text-align:center;padding-bottom:10px">Настройки сохраняются автоматически</p>`
    });
  };

  App.themes = function () {
    return [
      { id: 'green', name: 'Зелёная', colors: ['#eeeed2', '#769656', '#769656', '#eeeed2'] },
      { id: 'brown', name: 'Дерево', colors: ['#f0d9b5', '#b58863', '#b58863', '#f0d9b5'] },
      { id: 'blue', name: 'Синяя', colors: ['#dde4e8', '#8ca2ad', '#8ca2ad', '#dde4e8'] },
      { id: 'purple', name: 'Лаванда', colors: ['#e9e2f2', '#8e76a8', '#8e76a8', '#e9e2f2'] },
      { id: 'night', name: 'Ночь', colors: ['#c9d0d2', '#5f707a', '#5f707a', '#c9d0d2'] },
      { id: 'wood', name: 'Клён', colors: ['#e7cfa8', '#a87546', '#a87546', '#e7cfa8'] },
      { id: 'obsidian', name: 'Тёмная', colors: ['#23353b', '#131f24', '#131f24', '#23353b'] },
      { id: 'paper', name: 'Светлая', colors: ['#ffffff', '#f2f4f5', '#f2f4f5', '#ffffff'] }
    ];
  };

  // Board arrows follow the board palette. The six classic boards keep the
  // familiar gold hint / green best / red threat; the dark and light boards use
  // cool blues, mint and muted coral so nothing clashes with their blue-grey
  // pieces and coordinates.
  App.arrowColor = function (kind) {
    const theme = (App.state && App.state.settings && App.state.settings.theme) || 'green';
    const cool = theme === 'obsidian' || theme === 'paper';
    if (!cool) {
      if (kind === 'best') return '#81b64c';
      if (kind === 'threat') return '#e85a51';
      return '#f0b93b';
    }
    const dark = theme === 'obsidian';
    if (kind === 'best') return dark ? '#5ac9a4' : '#3d8f6d';
    if (kind === 'threat') return dark ? '#e4807a' : '#c2544c';
    return dark ? '#63b6d8' : '#4a8fb5';
  };

  App.pieceSets = function () {
    return [
      { id: 'classic', name: 'Классические' },
      { id: 'minimal', name: 'Минималистичные' }
    ];
  };

  // Interface palettes. "warm" is the original look, "light" and "dark" are the
  // white and blue-black themes.
  App.appThemes = function () {
    return [
      { id: 'warm', name: 'Тёплая', bg: '#242320', ink: '#f4f3ee', muted: '#a8a49a', accent: '#96cd5b' },
      { id: 'light', name: 'Светлая', bg: '#ffffff', ink: '#0f1b20', muted: '#55656c', accent: '#6aa63a' },
      { id: 'dark', name: 'Тёмная', bg: '#131f24', ink: '#eef5f7', muted: '#a3b6bd', accent: '#96cd5b' }
    ];
  };

  App.applyAppTheme = function () {
    const id = (App.state && App.state.settings && App.state.settings.appTheme) || 'warm';
    const meta = App.appThemes().find((t) => t.id === id) || App.appThemes()[0];
    document.documentElement.dataset.appTheme = meta.id;
    const tag = document.querySelector('meta[name="theme-color"]');
    if (tag) tag.setAttribute('content', meta.bg);
    // In the Android app keep the status and navigation bars in step with the
    // chosen palette; the light theme needs dark system icons.
    const bridge = global.GambitNative;
    if (bridge && typeof bridge.setSystemBars === 'function') {
      try { bridge.setSystemBars(meta.bg, meta.id === 'light'); } catch (e) { /* older shells */ }
    }
  };

  // Which artwork each colour uses for a piece set, following the same rule as
  // GambitUI.pieceSVG: the classic set is universal; the minimal set adapts to
  // the board theme (both colours from one set on the dark/light boards, a mix
  // of night-white and day-black everywhere else).
  App.pieceSetPreview = function (id, theme) {
    const th = theme || App.state.settings.theme;
    if (id === 'classic') return ['classic', 'classic'];
    if (th === 'obsidian') return ['night', 'night'];
    if (th === 'paper') return ['day', 'day'];
    return ['night', 'day'];
  };

  // Live preview: the selected board with the selected piece set.
  App.boardPreviewHTML = function () {
    const st = App.state.settings;
    const rows = ['rnbqkbnr', 'pppppppp', '........', '........', '........', '........', 'PPPPPPPP', 'RNBQKBNR'];
    let cells = '';
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const ch = rows[r][f];
        const light = (r + f) % 2 === 0;
        const piece = ch === '.' ? '' : App.U.pieceSVG(ch.toLowerCase(), ch === ch.toUpperCase() ? 'w' : 'b', st.theme, st.pieceSet);
        cells += `<div class="sq ${light ? 'light' : 'dark'}">${piece}</div>`;
      }
    }
    return `<div class="board pv-board" data-theme="${st.theme}"><div class="board-squares">${cells}</div></div>`;
  };

  App.openAppearance = function () {
    const s = App.state;
    const boardOptions = App.themes().map((t) => `<button class="theme-swatch ${s.settings.theme === t.id ? 'selected' : ''}" data-act="set-theme" data-theme="${t.id}"><span class="ts-board">${t.colors.map(c => `<i style="background:${c}"></i>`).join('')}</span>${t.name}</button>`).join('');
    const pieceOptions = App.pieceSets().map((p) => {
      const [w, b] = App.pieceSetPreview(p.id);
      return `<button class="piece-tile ${s.settings.pieceSet === p.id ? 'selected' : ''}" data-act="set-piece-set" data-piece-set="${p.id}"><span class="ps-prev"><img src="${App.U.assetUrl(`img/pieces/${w}/wn.png`)}" alt="" aria-hidden="true" draggable="false"><img src="${App.U.assetUrl(`img/pieces/${b}/bn.png`)}" alt="" aria-hidden="true" draggable="false"></span><span>${p.name}</span></button>`;
    }).join('');
    const appOptions = App.appThemes().map((t) => `<button class="app-theme ${s.settings.appTheme === t.id ? 'selected' : ''}" data-act="set-app-theme" data-app-theme="${t.id}"><span class="at-prev" style="background:${t.bg}"><i style="background:${t.ink}"></i><i class="t" style="background:${t.muted}"></i><i class="a" style="background:${t.accent}"></i></span>${t.name}</button>`).join('');
    App.showSheet({
      title: 'Оформление',
      body: `<div class="mini-label">Тема приложения</div>
      <div class="app-theme-grid">${appOptions}</div>
      <div class="mini-label" style="margin-top:14px">Тема доски</div>
      <div id="appearancePreview">${App.boardPreviewHTML()}</div>
      <div class="theme-grid">${boardOptions}</div>
      <div class="mini-label" style="margin-top:14px">Тема фигур</div>
      <div class="piece-grid">${pieceOptions}</div>
      <p class="tiny muted" style="margin-top:12px;line-height:1.45">Классические фигуры одинаковы на любой доске. Минималистичные подстраиваются под доску: на тёмной играют светлым набором, на светлой — дневным, на остальных белые берутся из ночного набора, а чёрные — из дневного.</p>`
    });
  };

  App.openAbout = function () {
    App.showSheet({
      title: 'О приложении',
      body: `<div class="about-sheet">
        <div class="about-logo" style="width:70px;height:70px;margin:0 auto 12px">${App.U.pieceSVG('n', 'w')}</div>
        <h3 style="text-align:center;font-family:var(--font-display);font-size:20px">Gambit</h3>
        <p style="text-align:center;color:var(--muted);font-size:12px;margin-top:4px">Шахматы офлайн · версия ${App.version}</p>
        <p style="color:var(--muted);font-size:12px;line-height:1.6;margin-top:14px">Полностью автономные шахматы: играйте с 16 персонажами и движком с настраиваемой сложностью, решайте задачи и проходите уроки. Приложение не требует интернета и не отправляет ваши данные.</p>
        <div class="about-facts">
          <div><b>${App.D.PUZZLES.length}</b><span>задач</span></div>
          <div><b>${App.D.LESSONS.length}</b><span>уроков</span></div>
          <div><b>17</b><span>соперников</span></div>
        </div>
        <p style="color:var(--muted-2);font-size:10px;line-height:1.7;margin-top:16px">Дизайн интерфейса, аватары и звук созданы для этого приложения. Шахматный движок Stockfish распространяется по лицензии GNU GPL версии 3. Исходный код используемой сборки: <a href="https://github.com/lichess-org/dart-multistockfish/tree/v0.6.1/pkgs/multistockfish_light" onclick="try{GambitNative.openExternalUrl(this.href)}catch(e){}return false" style="color:var(--green-bright)">Stockfish Light, multistockfish v0.6.1</a>; исходный проект: <a href="https://github.com/official-stockfish/Stockfish" onclick="try{GambitNative.openExternalUrl(this.href)}catch(e){}return false" style="color:var(--green-bright)">Stockfish</a>. Текст лицензии: <a href="https://www.gnu.org/licenses/gpl-3.0.html" onclick="try{GambitNative.openExternalUrl(this.href)}catch(e){}return false" style="color:var(--green-bright)">GNU GPLv3</a>. Данные для NNUE связаны с проектом Leela Chess Zero и лицензированы по <a href="https://opendatacommons.org/licenses/odbl/" onclick="try{GambitNative.openExternalUrl(this.href)}catch(e){}return false" style="color:var(--green-bright)">ODbL</a>. Задачи основаны на базе Lichess Puzzles (CC0 1.0). Шрифты Unbounded и Inter распространяются по лицензии SIL Open Font License.</p>
      </div>`
    });
  };

  // Copy through a chain of fallbacks: async Clipboard API -> native bridge ->
  // hidden textarea with execCommand. The promise resolves only when one of the
  // paths worked and rejects otherwise, so the caller can tell success apart
  // from a silent failure (a denied Clipboard API used to swallow everything).
  App.copyText = function (text) {
    const value = text == null ? '' : String(text);
    const legacyCopy = () => {
      try {
        if (global.GambitNative && GambitNative.copyText) {
          GambitNative.copyText(value);
          return Promise.resolve();
        }
      } catch (e) {}
      if (!document.body) return Promise.reject(new Error('copy unavailable'));
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { ta.setSelectionRange(0, value.length); } catch (e) {}
      let copied = false;
      try { copied = document.execCommand('copy'); } catch (e) { copied = false; }
      ta.remove();
      return copied ? Promise.resolve() : Promise.reject(new Error('copy failed'));
    };
    const clipboard = navigator.clipboard;
    if (clipboard && typeof clipboard.writeText === 'function') {
      try {
        // A rejected writeText (permission denied, document not focused) must
        // continue to the native/textarea fallback instead of ending here.
        return Promise.resolve(clipboard.writeText(value)).then(null, legacyCopy);
      } catch (e) {}
    }
    return legacyCopy();
  };

  // Copy a PGN and report the real result in a toast, for both outcomes.
  App.copyTextWithToast = function (text, okMessage) {
    return App.copyText(text).then(
      () => { App.toast(okMessage || 'PGN скопирован в буфер обмена', 'green'); return true; },
      () => { App.toast('Не удалось скопировать PGN. Попробуйте ещё раз.', 'red'); return false; }
    );
  };

  App.shareText = function (text, title) {
    if (!text) return;
    try {
      if (global.GambitNative && GambitNative.shareText) { GambitNative.shareText(text); return; }
    } catch (e) {}
    if (navigator.share) {
      navigator.share({ title: title || 'Партия в Gambit', text }).catch((err) => {
        if (err && err.name === 'AbortError') return;
        App.copyTextWithToast(text);
      });
      return;
    }
    App.copyTextWithToast(text);
  };

  App.exportLastGame = function () {
    const pgn = App.state.lastPgn;
    if (!pgn) { App.toast('Сыграйте партию, чтобы поделиться PGN'); return; }
    App.shareText(pgn, 'Последняя партия в Gambit');
  };

  App.saveLastGamePgn = function () {
    const pgn = App.state.lastPgn;
    if (!pgn) { App.toast('Сыграйте партию, чтобы сохранить PGN'); return; }
    try {
      if (global.GambitNative && GambitNative.savePgn) { GambitNative.savePgn(pgn); return; }
    } catch (e) {}
    App.copyTextWithToast(pgn);
  };

  App.resetProgress = function () {
    App.confirm({
      title: 'Сбросить прогресс?',
      text: 'Рейтинги, статистика, короны, сохранённые партии, разборы, решённые задачи и уроки будут удалены. Профиль и настройки сохранятся.',
      confirmText: 'Сбросить',
      danger: true,
      icon: 'refresh',
      onConfirm: () => {
        const s = App.state;
        const profile = s.profile, settings = s.settings, prefs = s.prefs;
        const fresh = defaults();
        App.state.profile = profile;
        App.state.settings = settings;
        App.state.prefs = prefs;
        App.state.stats = fresh.stats;
        App.state.crowns = {};
        App.state.games = [];
        App.state.savedGame = null;
        App.state.daily = fresh.daily;
        App.state.lastPgn = '';
        App.state.lastGame = null;
        App._lesson = null;
        App.ui.activeLesson = null;
        App.ui.activePuzzle = null;
        App._analysis = null;
        try {
          if (global.ChessyReview && global.ChessyReview.clearAll) {
            global.ChessyReview.clearAll().catch((e) => console.warn('review clear', e));
          }
        } catch (e) { console.warn('review clear', e); }
        App.save();
        App.syncNotifications();
        App.setTab('more');
        App.toast('Прогресс сброшен', 'green');
      }
    });
  };

  /* ---------------- ACTIONS ---------------- */
  App.handleAction = function (act, el) {
    const s = App.state;
    switch (act) {
      case 'tab':
        App.click();
        if (App.ui.screens.length) { App.ui.screens.forEach((x) => x.close(true)); App.ui.screens = []; }
        App.setTab(el.dataset.tab);
        break;
      case 'close-top':
        App.closeTopLayer();
        break;
      case 'pick-bot':
        App.click(); App.openBotPicker(); break;
      case 'set-time':
        App.state.prefs.timeControl = el.dataset.id; App.save(); App.click();
        App.paintHomeChoices();
        break;
      case 'set-color':
        App.state.prefs.color = el.dataset.color; App.save(); App.click();
        App.paintHomeChoices();
        break;
      case 'start-game':
        App.click();
        if (App.startGame) App.startGame();
        break;
      case 'start-local':
        App.click();
        if (App.openLocalGame) App.openLocalGame();
        break;
      case 'continue-game':
        App.click();
        if (App.resumeGame) App.resumeGame(el.dataset.id || null);
        break;
      case 'resume-saved-game':
        App.click();
        if (App.resumeGame) App.resumeGame(el.dataset.id || null);
        break;
      case 'view-saved-game':
        App.click();
        if (App.openSavedGameView) App.openSavedGameView(el.dataset.id);
        break;
      case 'delete-saved-game':
        App.click();
        App.askDeleteGame(el.dataset.id);
        break;
      case 'open-daily':
        App.click();
        if (App.openDailyPuzzle) App.openDailyPuzzle();
        break;
      case 'open-category':
        App.click();
        if (App.openPuzzleCategory) App.openPuzzleCategory(el.dataset.cat);
        break;
      case 'open-lesson':
        App.click();
        if (el.dataset.id && App.openLesson) App.openLesson(el.dataset.id);
        break;
      case 'edit-profile':
        App.click(); App.openProfile(); break;
      case 'open-settings':
        App.click(); App.openSettings(); break;
      case 'open-appearance':
        App.click(); App.openAppearance(); break;
      case 'open-about':
        App.click(); App.openAbout(); break;
      case 'export-pgn':
        App.click(); App.exportLastGame(); break;
      case 'save-last-pgn':
        App.click(); App.saveLastGamePgn(); break;
      case 'toggle-setting': {
        const key = el.dataset.key;
        s.settings[key] = !s.settings[key];
        el.classList.toggle('on', s.settings[key]);
        if (key === 'sound') App.sound.enabled = s.settings.sound;
        App.save();
        if (key === 'notifications') App.syncNotifications(s.settings.notifications);
        if (key === 'autoFlipLocal' && App.ui.gameScreen && App.ui.gameScreen.autoFlipSettingChanged) {
          App.ui.gameScreen.autoFlipSettingChanged();
        }
        if ((key === 'analysisBestArrows' || key === 'analysisThreatArrows')
          && App._analysis && App._analysis.syncArrowSettings) {
          App._analysis.syncArrowSettings();
        }
        if (App.refreshOpenBoards) App.refreshOpenBoards();
        App.haptic(8);
        break;
      }
      case 'set-theme':
        s.settings.theme = el.dataset.theme;
        App.save();
        App.haptic(8);
        $$('.theme-swatch[data-theme]').forEach((x) => x.classList.toggle('selected', x.dataset.theme === s.settings.theme));
        $$('.theme-option[data-theme]').forEach((x) => x.classList.toggle('selected', x.dataset.theme === s.settings.theme));
        // The minimal piece set depends on the board, so refresh its previews.
        $$('.ps-prev').forEach((box) => {
          const btn = box.closest('[data-piece-set]');
          if (!btn) return;
          const [w, b] = App.pieceSetPreview(btn.dataset.pieceSet);
          const imgs = box.querySelectorAll('img');
          if (imgs[0]) imgs[0].src = App.U.assetUrl(`img/pieces/${w}/wn.png`);
          if (imgs[1]) imgs[1].src = App.U.assetUrl(`img/pieces/${b}/bn.png`);
        });
        const pvA = document.getElementById('appearancePreview');
        if (pvA) pvA.innerHTML = App.boardPreviewHTML();
        if (App.refreshOpenBoards) App.refreshOpenBoards();
        App.toast('Тема: ' + (App.themes().find((t) => t.id === s.settings.theme) || {}).name);
        break;
      case 'set-app-theme':
        s.settings.appTheme = el.dataset.appTheme;
        App.applyAppTheme();
        App.save();
        App.haptic(8);
        $$('.app-theme[data-app-theme]').forEach((x) => x.classList.toggle('selected', x.dataset.appTheme === s.settings.appTheme));
        App.toast('Тема приложения: ' + (App.appThemes().find((t) => t.id === s.settings.appTheme) || {}).name);
        break;
      case 'set-piece-set':
        s.settings.pieceSet = el.dataset.pieceSet === 'classic' ? 'classic' : 'minimal';
        App.save();
        App.haptic(8);
        $$('.theme-swatch[data-piece-set], .piece-tile[data-piece-set]').forEach((x) => x.classList.toggle('selected', x.dataset.pieceSet === s.settings.pieceSet));
        $$('.theme-option[data-piece-set]').forEach((x) => x.classList.toggle('selected', x.dataset.pieceSet === s.settings.pieceSet));
        const pvB = document.getElementById('appearancePreview');
        if (pvB) pvB.innerHTML = App.boardPreviewHTML();
        if (App.refreshOpenBoards) App.refreshOpenBoards();
        App.toast('Фигуры: ' + (App.pieceSets().find((p) => p.id === s.settings.pieceSet) || {}).name);
        break;
      case 'preview-notification':
        if (global.GambitNative && GambitNative.notificationsPreview) {
          GambitNative.notificationsPreview();
        } else {
          App.toast('Доступно только в Android', 'red');
        }
        break;
      case 'wear-sync':
        if (global.GambitSync) GambitSync.syncNow();
        else App.toast('Синхронизация доступна только в Android');
        break;
      case 'reset-progress':
        App.closeTopLayer();
        App.resetProgress();
        break;
      default:
        if (App.handleFeatureAction) App.handleFeatureAction(act, el);
    }
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.disabled) return;
    App.handleAction(el.dataset.act, el);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (App.back()) e.preventDefault(); return; }
    if (!App._analysis || App.ui.layers.length || App.ui.screens.length !== 1) return;
    if (e.key === 'ArrowLeft') { App._analysis.goTo(App._analysis.ply - 1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { App._analysis.goTo(App._analysis.ply + 1); e.preventDefault(); }
    else if (e.key === 'Home') { App._analysis.goTo(0); e.preventDefault(); }
    else if (e.key === 'End') { App._analysis.goTo(App._analysis.positions.length - 1); e.preventDefault(); }
  });

  if (App.webRoutes() && typeof window !== 'undefined') {
    window.addEventListener('popstate', () => {
      if (!App.ui.booted) return;
      App.applyRoute(App.parseRoute(), { fromHistory: true });
    });
  }

  /* ---------------- INIT ---------------- */
  App.init = function () {
    if (App.ui.booted) return;
    App.ui.booted = true;
    App.state = App.loadState();
    App.applyAppTheme();
    App._dayKey = App.todayKey();
    App._dayDirty = false;
    App.sound.enabled = App.state.settings.sound;
    $('#splashLogo').innerHTML = App.U.pieceSVG('n', 'w');
    App.updateChrome();
    App.syncNotifications();
    $('#profileBtn').addEventListener('click', () => { if (App.ui.screens.length) return; App.openProfile(); });
    $('#streakPill').addEventListener('click', () => { if (App.ui.screens.length) return; App.setTab('puzzles'); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && App.state) App.refreshDay();
    });
    App.applyRoute(App.parseRoute(), { initial: true });
    setTimeout(() => {
      const splash = $('#splash');
      if (!splash) return;
      splash.classList.add('hidden');
      setTimeout(() => splash.remove(), 500);
    }, 900);
    App.updateKeepScreen();
    if (App.startClockLoop) App.startClockLoop();
  };

  document.addEventListener('DOMContentLoaded', () => App.init());
  if (document.readyState !== 'loading') App.init();
})(window);
