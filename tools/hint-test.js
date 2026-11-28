const path = require('path');

global.window = global;
global.document = {
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {} })
};

const C = require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
global.App = {
  U: { escapeHtml: (s) => String(s), pieceSVG: () => '<svg></svg>' },
  D: { PUZZLE_CATEGORIES: [], PUZZLES: [], LESSONS: [] },
  C,
  icon: () => '',
  state: { settings: {} },
  ui: {},
  haptic: () => {},
  sound: {}
};
require(path.join(__dirname, '../app/src/main/assets/www/js/features.js'));

let engineCalls = 0;
const RealEngine = C.Engine;
C.Engine = function (...args) {
  engineCalls++;
  return new RealEngine(...args);
};

class FakeWorker {
  constructor(url) {
    this.url = url;
    this.terminated = false;
    FakeWorker.last = this;
    FakeWorker.created++;
  }
  postMessage(message) { this.message = message; }
  terminate() { this.terminated = true; }
}
FakeWorker.created = 0;
FakeWorker.last = null;
global.Worker = FakeWorker;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

function makeScreen() {
  const btn = {
    innerHTML: '<svg></svg><span>Подсказка</span>',
    disabled: false,
    classList: {
      values: new Set(),
      add(name) { this.values.add(name); },
      remove(name) { this.values.delete(name); },
      contains(name) { return this.values.has(name); }
    }
  };
  const screenEl = {
    querySelector: (selector) => selector === '[data-act="game-hint"]' ? btn : null
  };
  const s = Object.create(App.GameScreen.prototype);
  s.mode = 'bot';
  s.playerColor = 'w';
  s.game = new C.Chess();
  s.viewPly = null;
  s.over = false;
  s.thinking = false;
  s.hintLoading = false;
  s.hintRequest = 0;
  s.hintWorker = null;
  s.hintWatchdog = null;
  s._hintBtnHtml = '';
  s.screen = { el: screenEl };
  s.active = true;
  s.hint = null;
  s.arrows = [];
  s.hintTimer = null;
  s.toasts = [];
  s.applied = [];
  s.renderStatus = () => {};
  s.refreshBoard = () => {};
  s.toast = (msg) => s.toasts.push(msg);
  s.spendCrown = () => { s.crownSpent = (s.crownSpent || 0) + 1; };
  s.applyHint = (from, to) => { s.applied.push({ from, to }); s.hint = { from, to }; };
  s._btn = btn;
  return s;
}

let s = makeScreen();
s.hintMove();
const first = FakeWorker.last;
check('hintMove returns without running the engine on the UI thread', engineCalls === 0, { engineCalls });
check('hint request starts in a worker', !!first && first.message && first.message.type === 'hint', first && first.message);
check('hint button is disabled and shows progress',
  s.hintLoading && s._btn.disabled && s._btn.classList.contains('is-loading') && s._btn.innerHTML.includes('Поиск'),
  { loading: s.hintLoading, disabled: s._btn.disabled, html: s._btn.innerHTML });

const beforeSecond = FakeWorker.created;
s.hintMove();
check('second hint is ignored while the first is running', FakeWorker.created === beforeSecond && s.hintLoading, {
  created: FakeWorker.created, before: beforeSecond
});

first.onmessage({ data: { id: first.message.id, ok: true, from: 'e2', to: 'e4' } });
check('worker result applies the hint', s.applied.length === 1 && s.applied[0].from === 'e2' && s.applied[0].to === 'e4',
  s.applied);
check('worker is terminated and the button is restored',
  first.terminated && !s.hintWorker && !s.hintLoading && !s._btn.disabled
    && !s._btn.classList.contains('is-loading') && s._btn.innerHTML.includes('Подсказка'),
  { terminated: first.terminated, worker: !!s.hintWorker, loading: s.hintLoading, disabled: s._btn.disabled, html: s._btn.innerHTML });
check('no synchronous engine call was made', engineCalls === 0, { engineCalls });

s.hintMove();
const second = FakeWorker.last;
const secondId = second.message.id;
s.cancelHint();
check('cancel terminates the worker and clears progress',
  second.terminated && !s.hintWorker && !s.hintLoading && !s._btn.disabled,
  { terminated: second.terminated, worker: !!s.hintWorker, loading: s.hintLoading, disabled: s._btn.disabled });
second.onmessage({ data: { id: secondId, ok: true, from: 'd2', to: 'd4' } });
check('late result after cancellation is ignored', s.applied.length === 1, s.applied);

s.hintMove();
const third = FakeWorker.last;
third.onerror({ message: 'boom' });
check('worker error releases the button and reports failure',
  third.terminated && !s.hintLoading && !s._btn.disabled && s.toasts.includes('Не удалось найти подсказку'),
  { terminated: third.terminated, loading: s.hintLoading, disabled: s._btn.disabled, toasts: s.toasts });

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
