const path = require('path');

global.window = global;
global.addEventListener = () => {};
global.removeEventListener = () => {};
global.document = {
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  removeEventListener: () => {},
  readyState: 'loading',
  visibilityState: 'visible',
  hidden: false,
  createElement: () => ({
    style: {}, classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {}, setAttribute() {}, remove() {}
  })
};

let storage = {};
let quota = Infinity;
let forcedErrorName = null;
function quotaError() {
  const e = new Error('quota');
  e.name = 'QuotaExceededError';
  return e;
}
function storageSize() {
  return Object.keys(storage).reduce((n, key) => n + key.length + storage[key].length, 0);
}
global.localStorage = {
  getItem(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; },
  setItem(key, value) {
    if (forcedErrorName) {
      const e = new Error(forcedErrorName);
      e.name = forcedErrorName;
      throw e;
    }
    value = String(value);
    const old = storage[key];
    storage[key] = value;
    if (storageSize() > quota) {
      if (old === undefined) delete storage[key];
      else storage[key] = old;
      throw quotaError();
    }
  },
  removeItem(key) { delete storage[key]; },
  clear() { storage = {}; }
};

const C = require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
const BOTS = [
  { id: 'sofia', name: 'София', rating: 1200, country: 'BR', avatar: 4, tier: 'intermediate', tag: 'Играет быстро и смело' },
  { id: 'tim', name: 'Тим', rating: 600, country: 'US', avatar: 0, tier: 'beginner', tag: 'Весёлый новичок' },
  { id: 'processor', name: 'Движок', rating: 1200, country: null, avatar: 0, tier: 'special', isProcessor: true }
];
const TIME_CONTROLS = [
  { id: '5+0', label: '5 мин', sub: 'Блиц', minutes: 5, inc: 0 },
  { id: '10+0', label: '10 мин', sub: 'Рапид', minutes: 10, inc: 0 },
  { id: '3+2', label: '3+2', sub: 'Блиц', minutes: 3, inc: 2 }
];

global.GambitUI = {
  escapeHtml: (s) => String(s),
  icon: () => '<svg></svg>',
  reviewIcon: () => '',
  pieceSVG: () => '<svg></svg>',
  avatarSVG: () => '<svg></svg>',
  flagSVG: () => '<svg></svg>',
  processorAvatar: () => '<svg></svg>'
};
global.GambitData = {
  BOTS,
  AVATARS: Array.from({ length: 16 }, (_, i) => ({ src: 'img/avatars/human' + i + '.png' })),
  TIME_CONTROLS,
  COUNTRIES: [],
  PUZZLE_CATEGORIES: [],
  PUZZLES: [],
  LESSONS: [],
  normalizeCpuRating(value) {
    const n = Number(value);
    const safe = Number.isFinite(n) ? n : 1200;
    return Math.max(100, Math.min(3000, Math.round(safe / 100) * 100));
  },
  getBot(key, rating) {
    let bot = BOTS.find((b) => b.id === key);
    if (!bot && typeof key === 'number') bot = BOTS.find((b) => !b.isProcessor && b.rating === key);
    if (!bot) bot = BOTS[0];
    if (bot.isProcessor) return Object.assign({}, bot, { rating: Number(rating) || 1200 });
    return Object.assign({}, bot);
  },
  getTimeControl(id) {
    return TIME_CONTROLS.find((t) => t.id === id) || TIME_CONTROLS[0];
  }
};
global.ChessEngine = C;
global.GambitBoard = { BoardView: function () {} };
global.GambitSound = { enabled: false };

require(path.join(__dirname, '../app/src/main/assets/www/js/app.js'));
require(path.join(__dirname, '../app/src/main/assets/www/js/features.js'));
const App = global.App;
const KEY = App.KEY;
const BACKUP = KEY + '_backup';

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}
function clearStorage() {
  storage = {};
  quota = Infinity;
  forcedErrorName = null;
}
function silently(fn) {
  const warn = console.warn;
  console.warn = () => {};
  try { return fn(); }
  finally { console.warn = warn; }
}
function baseState(overrides) {
  const now = 1000;
  return Object.assign({
    version: 2,
    profile: { name: 'Игрок', avatar: 0, country: 'RU', joined: now },
    settings: { sound: false, haptics: true, coords: true, showLegal: true, theme: 'green', animate: true, confetti: true, reviewPreset: 'balanced' },
    stats: {
      rating: 1200, games: 0, wins: 0, draws: 0, losses: 0, history: [],
      ratingSnapshot: { rating: 1200, games: 0, wins: 0, draws: 0, losses: 0, history: [], updatedAt: now },
      ratingArchiveComplete: true,
      puzzleRating: 1000, puzzlesSolved: 0, puzzleAttempts: 0, streak: 0, bestStreak: 0,
      lastSolve: null, lessons: {}, puzzleDone: {}, totalMoveTime: 0
    },
    prefs: { botId: 'sofia', botRating: 1200, processorRating: 1200, timeControl: '5+0', color: 'random' },
    crowns: {}, games: [], savedGame: null, daily: { key: null, done: false }, lastPgn: '', lastGame: null
  }, overrides || {});
}

// Legacy savedGame must pass through the same normalizer as the archive.
clearStorage();
storage[KEY] = JSON.stringify(baseState({
  stats: {
    rating: 1300, games: 2, wins: 1, draws: 0, losses: 1, history: [],
    ratingSnapshot: { rating: 1300, games: 2, wins: 1, draws: 0, losses: 1, history: [], updatedAt: 1 },
    ratingArchiveComplete: true, puzzleRating: 1000, puzzlesSolved: 0, puzzleAttempts: 0,
    streak: 0, bestStreak: 0, lastSolve: null, lessons: {}, puzzleDone: {}, totalMoveTime: 0
  },
  savedGame: {
    id: 'legacy-1', mode: 'weird', playerColor: 'black', timeId: 'bogus',
    moves: ['e2e4', 'bad', 'e7e5'], savedAt: 12345, botId: 'sofia'
  }
}));
let s = App.loadState();
App.state = s;
let legacy = s.games.find((g) => g.id === 'legacy-1');
check('legacy savedGame is migrated', !!legacy);
check('legacy mode is normalized', legacy && legacy.mode === 'bot', legacy && legacy.mode);
check('legacy player color is normalized', legacy && legacy.playerColor === 'w', legacy && legacy.playerColor);
check('legacy time control is normalized', legacy && legacy.timeId === '5+0', legacy && legacy.timeId);
check('legacy moves are filtered and lowercased', legacy && legacy.moves.join(',') === 'e2e4,e7e5', legacy && legacy.moves);
check('legacy savedAt becomes timestamps', legacy && legacy.startedAt === 12345 && legacy.updatedAt === 12345,
  legacy && { startedAt: legacy.startedAt, updatedAt: legacy.updatedAt });
check('legacy savedGame is cleared', s.savedGame === null);

// Archive records are normalized and duplicate ids are replaced.
clearStorage();
storage[KEY] = JSON.stringify(baseState({
  games: [
    { id: 'dup', mode: 'LOCAL', playerColor: 'black', timeId: 'bad', moves: ['e2e4', 'junk', 'E7E5'], status: 'finished', result: 'win', updatedAt: 1 },
    { id: 'dup', mode: 'weird', playerColor: 'B', timeId: '10+0', moves: ['d2d4'], status: 'open', result: '*', updatedAt: 2 },
    { id: 'ok', mode: 'bot', playerColor: 'b', timeId: '3+2', moves: ['e2e4'], status: 'finished', result: '0-1', updatedAt: 3 }
  ]
}));
s = App.loadState();
App.state = s;
check('archive ids are unique', new Set(s.games.map((g) => g.id)).size === 3);
const first = s.games.find((g) => g.moves.includes('e2e4') && g.moves.includes('e7e5'));
check('archive mode is normalized', first && first.mode === 'local', first && first.mode);
check('archive player color is normalized', first && first.playerColor === 'w', first && first.playerColor);
check('archive time control is normalized', first && first.timeId === '5+0', first && first.timeId);
check('archive moves are filtered and lowercased', first && first.moves.join(',') === 'e2e4,e7e5', first && first.moves);
check('invalid archive result becomes unfinished', first && first.result === '*', first && first.result);
const second = s.games.find((g) => g.moves.includes('d2d4'));
check('second duplicate gets a new id', second && second.id !== 'dup', second && second.id);
check('second duplicate is normalized', second && second.mode === 'bot' && second.playerColor === 'b' && second.timeId === '10+0',
  second && { mode: second.mode, color: second.playerColor, time: second.timeId });

// A newer backup wins over an older main record, and a corrupt main falls back.
clearStorage();
const oldState = baseState({ savedAt: 100, games: [{ id: 'old', mode: 'bot', moves: ['e2e4'], status: 'open', playerColor: 'w', timeId: '5+0' }] });
const newState = baseState({ savedAt: 200, games: [{ id: 'new', mode: 'bot', moves: ['d2d4'], status: 'open', playerColor: 'b', timeId: '10+0' }] });
storage[KEY] = JSON.stringify(oldState);
storage[BACKUP] = JSON.stringify(newState);
s = App.loadState();
check('newer backup is preferred', s.games.some((g) => g.id === 'new') && !s.games.some((g) => g.id === 'old'),
  s.games.map((g) => g.id));
clearStorage();
storage[KEY] = '{broken';
storage[BACKUP] = JSON.stringify(newState);
s = silently(() => App.loadState());
check('corrupt main falls back to backup', s.games.some((g) => g.id === 'new'), s.games.map((g) => g.id));

// A full storage is cleaned by dropping the oldest finished game.
clearStorage();
s = App.loadState();
App.state = s;
s.stats.rating = 1212;
s.stats.games = 1;
s.stats.wins = 1;
s.stats.ratingArchiveComplete = true;
s.stats.ratingSnapshot = { rating: 1212, games: 1, wins: 1, draws: 0, losses: 0, history: [], updatedAt: 1 };
const longMoves = Array.from({ length: 180 }, (_, i) => (i % 2 ? 'e7e5' : 'e2e4'));
s.games = [
  { id: 'rated-old', mode: 'bot', status: 'finished', result: '1-0', playerColor: 'w', timeId: '5+0', moves: longMoves, oldRating: 1200, ratingDelta: 12, updatedAt: 10, botId: 'sofia', botRating: 1200 },
  { id: 'local-new', mode: 'local', status: 'finished', result: '1-0', playerColor: 'w', timeId: '5+0', moves: ['e2e4', 'e7e5'], updatedAt: 20 },
  { id: 'open', mode: 'bot', status: 'open', result: '*', playerColor: 'w', timeId: '5+0', moves: ['e2e4'], updatedAt: 30 }
];
const toasts = [];
App.toast = (msg, type) => toasts.push({ msg, type });
quota = JSON.stringify(s).length + 10;
const saved = silently(() => App.save());
check('save recovers by removing old finished games', saved === true);
check('oldest finished game is removed', !s.games.some((g) => g.id === 'rated-old'), s.games.map((g) => g.id));
check('newer finished game is kept', s.games.some((g) => g.id === 'local-new'));
check('unfinished game is kept', s.games.some((g) => g.id === 'open'));
check('rating is preserved after cleanup', s.stats.rating === 1212, s.stats.rating);
check('archive is marked incomplete after rated cleanup', s.stats.ratingArchiveComplete === false);
check('save error is shown', toasts.length > 0 && /Хранилище/.test(toasts[0].msg), toasts);

// If nothing can be removed, save reports failure instead of pretending success.
clearStorage();
s = App.loadState();
App.state = s;
s.games = [];
s.lastPgn = '';
s.lastGame = null;
quota = 1;
const failed = silently(() => App.save());
check('save reports failure when storage stays full', failed === false);
quota = Infinity;

// A non-quota storage error must not delete games as a side effect.
clearStorage();
s = App.loadState();
App.state = s;
s.games = [{ id: 'keep-me', mode: 'local', status: 'finished', result: '1-0', playerColor: 'w', timeId: '5+0', moves: ['e2e4'], updatedAt: 1 }];
s.lastPgn = 'keep pgn';
forcedErrorName = 'SecurityError';
const blocked = silently(() => App.save());
forcedErrorName = null;
check('non-quota save error reports failure', blocked === false);
check('non-quota save error keeps games', s.games.length === 1 && s.games[0].id === 'keep-me');
check('non-quota save error keeps transient data', s.lastPgn === 'keep pgn');

// A state that cannot be serialized must not trigger destructive cleanup.
clearStorage();
s = App.loadState();
App.state = s;
s.games = [{ id: 'cyclic-keep', mode: 'local', status: 'finished', result: '1-0', playerColor: 'w', timeId: '5+0', moves: ['e2e4'], updatedAt: 1 }];
s.self = s;
const cyclic = silently(() => App.save());
delete s.self;
check('unserializable state reports failure', cyclic === false);
check('unserializable state keeps games', s.games.length === 1 && s.games[0].id === 'cyclic-keep');

function screen() {
  const x = Object.create(App.GameScreen.prototype);
  x.opts = {};
  x.recordId = null;
  x.game = new C.Chess();
  x.timeMs = 300000;
  x.clocks = null;
  x.record = null;
  return x;
}
const validSave = {
  id: 'g1', mode: 'bot', playerColor: 'b', timeId: '5+0', botId: 'sofia', botRating: 1200,
  moves: ['e2e4', 'e7e5'], clocks: { w: 1234, b: 5678 }, clockStarted: true,
  startedAt: 1000, crownPotential: 2, assistUndo: 1, assistHint: 2
};
let x = screen();
x.restore(validSave);
check('restore keeps a valid player color', x.playerColor === 'b' && x.orientation === 'b', {
  color: x.playerColor, orientation: x.orientation
});
const upper = screen();
upper.restore(Object.assign({}, validSave, { mode: 'BOT', playerColor: 'B' }));
check('restore accepts uppercase mode and color', upper.mode === 'bot' && upper.playerColor === 'b' && upper.orientation === 'b', {
  mode: upper.mode, color: upper.playerColor, orientation: upper.orientation
});
check('restore keeps a valid time control', x.tc.id === '5+0' && x.timeMs === 300000, x.tc);
check('restore replays legal moves', x.game.history.length === 2);
check('restore keeps normalized clocks', x.clocks.w === 1234 && x.clocks.b === 5678, x.clocks);
check('restore keeps the record id', x.recordId === 'g1');

function rejects(name, patch) {
  const y = screen();
  let threw = false;
  try { y.restore(Object.assign({}, validSave, patch)); }
  catch (e) { threw = true; }
  check(name, threw);
}
rejects('restore rejects an invalid player color', { playerColor: 'black' });
rejects('restore rejects an invalid time control', { timeId: 'bogus' });
rejects('restore rejects an invalid mode', { mode: 'weird' });
rejects('restore rejects non-array moves', { moves: 'e2e4' });
rejects('restore rejects empty moves', { moves: [] });
rejects('restore rejects invalid move syntax', { moves: ['e2e4', 'junk'] });
rejects('restore rejects an illegal move', { moves: ['e2e5'] });
rejects('restore rejects a missing id', { id: '' });

let constructorThrew = false;
try {
  silently(() => new App.GameScreen({ resume: Object.assign({}, validSave, { playerColor: 'black' }), recordId: 'g1' }));
} catch (e) { constructorThrew = true; }
check('corrupt resume does not open a replacement game', constructorThrew && App.ui.screens.length === 0);

let synced = 0;
x = screen();
x.over = false;
x.game.history = [{}];
x._saveTimer = setTimeout(() => {}, 1000);
x.syncRecord = () => { synced++; };
x.flushSaved();
check('flushSaved writes immediately and clears the timer', synced === 1 && x._saveTimer === 0);
let paused = 0, flushed = 0;
x.pause = () => { paused++; x.paused = true; };
x.flushSaved = () => { flushed++; };
x.suspendForBackground();
check('background transition flushes the pending save', paused === 1 && flushed === 1);

clearStorage();
storage[KEY] = JSON.stringify(baseState());
s = App.loadState();
check('analysis arrows default to on for legacy settings',
  s.settings.analysisBestArrows === true && s.settings.analysisThreatArrows === true);

clearStorage();
storage[KEY] = JSON.stringify(baseState({
  settings: { sound: true, haptics: true, coords: true, showLegal: true,
    analysisBestArrows: false, analysisThreatArrows: false, theme: 'green', animate: true,
    confetti: true, reviewPreset: 'balanced' }
}));
s = App.loadState();
check('analysis arrow preferences survive a reload',
  s.settings.analysisBestArrows === false && s.settings.analysisThreatArrows === false);

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
