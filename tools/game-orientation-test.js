const path = require('path');

global.window = global;
global.document = {
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  removeEventListener: () => {},
  readyState: 'loading',
  visibilityState: 'visible',
  hidden: false,
  createElement: () => ({
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {}, setAttribute() {}, remove() {}, querySelector() { return null; }, querySelectorAll() { return []; }
  })
};
let storage = {};
global.localStorage = {
  getItem: (key) => (Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null),
  setItem: (key, value) => { storage[key] = String(value); },
  removeItem: (key) => { delete storage[key]; },
  clear: () => { storage = {}; }
};

const C = require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
const BOTS = [
  { id: 'sofia', name: 'София', rating: 1200, country: 'BR', avatar: 4, tier: 'intermediate' },
  { id: 'processor', name: 'Движок', rating: 1200, country: null, avatar: 0, tier: 'special', isProcessor: true }
];
const TIME_CONTROLS = [
  { id: '5+0', label: '5 мин', sub: 'Блиц', minutes: 5, inc: 0 },
  { id: '3+2', label: '3+2', sub: 'Блиц', minutes: 3, inc: 2 }
];

global.GambitUI = {
  escapeHtml: (s) => String(s),
  icon: () => '<svg></svg>',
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
App.state = App.loadState();
App.markActivity = () => {};
App.haptic = () => {};

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

function makeGame(mode, opts) {
  const g = Object.create(App.GameScreen.prototype);
  g.opts = opts || {};
  g.mode = mode;
  g.game = new C.Chess();
  g.playerColor = 'w';
  g.orientation = mode === 'bot' ? g.playerColor : 'w';
  g.viewPly = null;
  g.viewGame = null;
  g.over = false;
  g.thinking = false;
  g.paused = false;
  g.selected = null;
  g.lastMove = null;
  g.hint = null;
  g.arrows = [];
  g.hintTimer = null;
  g.clocks = null;
  g.inc = 0;
  g.clockStarted = false;
  g.timeMs = null;
  g.tc = TIME_CONTROLS[0];
  g.recordId = null;
  g.record = null;
  g.bot = mode === 'bot' ? BOTS[0] : null;
  g.botId = mode === 'bot' ? BOTS[0].id : null;
  g.branch = null;
  g.crownPotential = 3;
  g.assistUndo = 0;
  g.assistHint = 0;
  g.ratingDelta = 0;
  g.oldRating = 1200;
  g.bestCrowns = 0;
  g.startTime = Date.now();
  g.finalText = '';
  g.endReason = '';
  g.resultToken = '*';
  g.savedCount = 0;
  g.renderCount = 0;
  g.botCalls = 0;
  g.renderAll = () => { g.renderCount++; };
  g.saveSaved = () => { g.savedCount++; };
  g.cancelHint = () => {};
  g.settleClock = () => false;
  g.sound = () => {};
  g.checkGameOver = () => false;
  g.maybeBot = () => { g.botCalls++; };
  return g;
}

check('new installs default to automatic local flip', App.state.settings.autoFlipLocal === true);

let g = makeGame('local');
g.makeMove({ from: 'e2', to: 'e4' });
check('local auto-flip shows Black after White moves', g.orientation === 'b', g.orientation);
g.makeMove({ from: 'e7', to: 'e5' });
check('local auto-flip shows White after Black moves', g.orientation === 'w', g.orientation);

App.state.settings.autoFlipLocal = false;
g = makeGame('local');
g.makeMove({ from: 'e2', to: 'e4' });
check('disabled auto-flip keeps the manual orientation', g.orientation === 'w', g.orientation);
App.state.settings.autoFlipLocal = true;

g = makeGame('bot');
g.makeMove({ from: 'e2', to: 'e4' });
check('bot games never auto-flip', g.orientation === 'w' && g.botCalls === 1, {
  orientation: g.orientation, botCalls: g.botCalls
});

g = makeGame('bot');
App.ui.gameScreen = g;
App.handleFeatureAction('game-flip', {});
check('flip action turns the bot board once', g.orientation === 'b', g.orientation);
check('manual flip is saved for resume', g.savedCount > 0, g.savedCount);
App.ui.gameScreen = null;

g = makeGame('local');
g.game.move('e2e4');
g.orientation = 'w';
App.state.settings.autoFlipLocal = true;
g.autoFlipSettingChanged();
check('enabling the setting flips to the side to move', g.orientation === 'b', g.orientation);
App.state.settings.autoFlipLocal = false;
g.orientation = 'w';
g.autoFlipSettingChanged();
check('disabling the setting leaves the board alone', g.orientation === 'w', g.orientation);
App.state.settings.autoFlipLocal = true;

g = makeGame('local');
g.orientation = 'b';
const record = g.buildRecord('open');
check('open record stores the board orientation', record.orientation === 'b', record.orientation);

function restore(save) {
  const x = Object.create(App.GameScreen.prototype);
  x.opts = {};
  x.recordId = null;
  x.game = new C.Chess();
  x.timeMs = 300000;
  x.clocks = null;
  x.record = null;
  x.restore(save);
  return x;
}

const baseSave = {
  id: 'g-orientation', mode: 'bot', playerColor: 'w', orientation: 'b',
  timeId: '5+0', botId: 'sofia', botRating: 1200, moves: ['e2e4']
};
let x = restore(baseSave);
check('resume restores a manually flipped bot board', x.orientation === 'b', x.orientation);
x = restore(Object.assign({}, baseSave, { orientation: 'x' }));
check('invalid saved orientation falls back to player color', x.orientation === 'w', x.orientation);
x = restore(Object.assign({}, baseSave, { mode: 'local', playerColor: 'w', orientation: null }));
check('old local saves resume from the side to move', x.orientation === 'b', x.orientation);

const normalized = App.normalizeGameRecord({ id: 'n1', mode: 'local', moves: ['e2e4'], orientation: 'b' });
check('record normalization keeps a valid orientation', normalized.orientation === 'b', normalized.orientation);
const invalid = App.normalizeGameRecord({ id: 'n2', mode: 'local', moves: ['e2e4'], orientation: 'diagonal' });
check('record normalization rejects an invalid orientation', invalid.orientation === null, invalid.orientation);

const saved = JSON.parse(JSON.stringify(App.state));
saved.savedAt = Date.now();
saved.settings.autoFlipLocal = false;
storage[App.KEY] = JSON.stringify(saved);
const loaded = App.loadState();
check('saved disabled auto-flip survives reload', loaded.settings.autoFlipLocal === false, loaded.settings.autoFlipLocal);
loaded.settings.autoFlipLocal = true;
App.state = loaded;
App.save();

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
