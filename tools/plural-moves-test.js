const path = require('path');
const fs = require('fs');

global.window = global;
global.document = {
  addEventListener: () => {},
  readyState: 'loading',
  querySelector: () => null,
  querySelectorAll: () => []
};
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
global.GambitUI = { escapeHtml: (s) => String(s) };
global.GambitData = {
  BOTS: [], AVATARS: [], TIME_CONTROLS: [], COUNTRIES: [], PUZZLES: [], LESSONS: [],
  normalizeCpuRating: (v) => v,
  getBot: () => ({ id: 'bot', name: 'Bot', rating: 1200 }),
  getTimeControl: () => ({ id: '5+0', minutes: 5, inc: 0 })
};
global.ChessEngine = {};
global.GambitBoard = {};
global.GambitSound = { enabled: false };

require(path.join(__dirname, '../app/src/main/assets/www/js/app.js'));
const App = global.App;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, JSON.stringify(extra)); }
}

const cases = [
  [0, 'ходов'], [1, 'ход'], [2, 'хода'], [3, 'хода'], [4, 'хода'],
  [5, 'ходов'], [10, 'ходов'], [11, 'ходов'], [12, 'ходов'], [14, 'ходов'],
  [15, 'ходов'], [20, 'ходов'], [21, 'ход'], [22, 'хода'], [24, 'хода'],
  [25, 'ходов'], [100, 'ходов'], [101, 'ход'], [111, 'ходов'], [112, 'ходов']
];
for (const [n, expected] of cases) {
  const actual = App.pluralMoves(n);
  check(`${n} -> ${expected}`, actual === expected, actual);
}

// The reported repro: four half-moves are "2 хода", not "2 ходов".
check('four half-moves read as "2 хода"',
  `${Math.ceil(4 / 2)} ${App.pluralMoves(Math.ceil(4 / 2))}` === '2 хода');

// The move history counter must use the helper.
const features = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/www/js/features.js'), 'utf8');
check('the history counter uses App.pluralMoves',
  /#gameLogCount[\s\S]{0,400}App\.pluralMoves\(moves\)/.test(features));
check('the history counter no longer has its own plural branch',
  !/=== 1 \? 'ход' : 'ходов'/.test(features));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
