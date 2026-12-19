const path = require('path');

function makeElement(extra) {
  return Object.assign({
    dataset: {},
    style: {},
    textContent: '',
    value: '1200',
    _listeners: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(type, cb) { (this._listeners[type] = this._listeners[type] || []).push(cb); },
    fire(type) { (this._listeners[type] || []).slice().forEach((cb) => cb({ target: this })); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0 }; }
  }, extra);
}

global.window = global;
global.document = {
  readyState: 'loading',
  hidden: false,
  addEventListener() {},
  querySelector() { return null; },
  querySelectorAll() { return []; },
  createElement() { return makeElement(); }
};
global.GambitUI = { escapeHtml: (s) => String(s) };
require(path.join(__dirname, '../app/src/main/assets/www/js/app.js'));

const App = global.App;
let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}

/* ---- stubs ---- */
const bots = [
  { id: 'sofia', name: 'София', rating: 1200, tier: 'beginner', country: 'BR' },
  { id: 'aisha', name: 'Аиша', rating: 1350, tier: 'beginner', country: 'US' }
];
App.D = {
  BOTS: bots,
  CPU_MIN: 800,
  CPU_MAX: 2400,
  normalizeCpuRating: (v) => Math.max(800, Math.min(2400, Math.round((Number(v) || 1200) / 100) * 100)),
  getBot: (id, rating) => (id === 'processor'
    ? { id: 'processor', name: 'Процессор', rating, isProcessor: true }
    : id === 'mittens'
      ? { id: 'mittens', name: 'Миттенс', rating: 600, isSpecial: true, tag: 'Слабый старт → Патрисия к 10-му ходу' }
      : (bots.find((b) => b.id === id) || bots[0])),
  AVATARS: []
};
App.state = { prefs: { botId: 'sofia', botRating: 1200, processorRating: 1200 } };
App.botAvatar = () => '';
App.botCrowns = () => [];
App.crownsHTML = () => '';
App.flag = () => '';
App.haptic = () => {};
App.paintHomeChoices = () => {};
App.save = () => {};
App.toast = () => {};

let confirmCalls = [];
App.confirmBot = (keepOpen) => { confirmCalls.push(keepOpen === true); };

/* ---- fake panel ---- */
const tiles = bots.map((b) => makeElement({ dataset: { id: b.id } }));
const tierButtons = [];
const body = makeElement();
const cpuPicker = makeElement();
const range = makeElement({ value: '1200' });
const label = makeElement();
const badge = makeElement();
const cpuSelect = makeElement();
const mittensSelect = makeElement();
body.querySelectorAll = (sel) => {
  if (sel === '.bot-tile') return tiles;
  if (sel === '[data-tier]') return tierButtons;
  return [];
};
body.querySelector = (sel) => ({
  '#cpuPicker': cpuPicker,
  '#cpuRange': range,
  '#cpuRatingLabel': label,
  '.cpu-badge': badge,
  '#cpuSelect': cpuSelect,
  '#mittensPicker': makeElement(),
  '#mittensSelect': mittensSelect
}[sel] || null);
const panel = makeElement();
panel.querySelector = (sel) => (sel === '.bot-picker-body' ? body : null);

let sheetOpts = null;
App.showSheet = (opts) => { sheetOpts = opts; return { close() {} }; };

App.openBotPicker();
check('picker sheet is created', !!sheetOpts);
check('picker renders on mount', typeof sheetOpts.onMount === 'function');
sheetOpts.onMount(panel);

check('no confirm button in picker body', !body.innerHTML.includes('bot-confirm'));
check('no confirm button label in picker body', !body.innerHTML.includes('Играть с этим ботом'));
check('bot tiles are rendered', tiles.length === 2);
check('Mittens special card is rendered', body.innerHTML.includes('Миттенс')
  && body.innerHTML.includes('300→2800') && body.innerHTML.includes('Патрисия'));

confirmCalls = [];
tiles[1].fire('click');
check('tapping a bot picks it immediately', confirmCalls.length === 1, confirmCalls);
check('tapping a bot closes the picker (no keepOpen)', confirmCalls[0] === false, confirmCalls);

confirmCalls = [];
cpuSelect.fire('click');
check('tapping the processor card picks it immediately', confirmCalls.length === 1 && confirmCalls[0] === false, confirmCalls);

confirmCalls = [];
mittensSelect.fire('click');
check('tapping Mittens picks the special opponent immediately', confirmCalls.length === 1 && confirmCalls[0] === false, confirmCalls);

confirmCalls = [];
range.value = '1800';
range.fire('input');
check('slider input only previews, does not commit', confirmCalls.length === 0, confirmCalls);
check('slider preview updates the rating label', label.textContent === 1800, label.textContent);
range.fire('change');
check('slider release applies the rating without closing', confirmCalls.length === 1 && confirmCalls[0] === true, confirmCalls);

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
