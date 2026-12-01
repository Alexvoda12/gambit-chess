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
  state: { settings: {}, stats: { puzzleDone: {} } },
  ui: {},
  haptic: () => {},
  sound: {}
};
require(path.join(__dirname, '../app/src/main/assets/www/js/features.js'));

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, JSON.stringify(extra)); }
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const P18 = {
  id: 'p18', category: 'tactics', fen: '3r2k1/6pp/3P1p2/8/4r3/2R3P1/7P/2R3K1 w - - 1 44',
  moves: ['c3c8', 'e4e8', 'd6d7', 'd8d7', 'c8e8'], san: 'Rc8 Ree8 d7 Rxd7 Rxe8+', side: 'w', rating: 1150, tag: 'Проходная пешка'
};
const P20 = {
  id: 'p20', category: 'tactics', fen: 'r7/p1RR4/1p5p/2p3p1/5k2/5P2/PP2rPKP/8 w - - 4 34',
  moves: ['d7f7', 'f4e5', 'c7e7', 'e5d4', 'e7e2'], san: 'Rf7+ Ke5 Rce7+ Kd4 Rxe2', side: 'w', rating: 1163, tag: 'Ладейный эндшпиль'
};

function makeSession(list, index) {
  const s = Object.create(App.PuzzleSession.prototype);
  s.list = list;
  s.index = index;
  s.daily = false;
  s.puzzle = null;
  s.game = null;
  s.ply = 0;
  s.solved = false;
  s.busy = false;
  s.errors = 0;
  s.usedHint = false;
  s.hintArrow = null;
  s.selected = null;
  s.lastMove = null;
  s.active = true;
  s.screen = { el: { dataset: {}, querySelector: () => null }, close() {} };
  s.board = { flash() {} };
  s.renders = [];
  s.refreshBoard = () => { s.renders.push({ last: s.lastMove ? s.lastMove.from + s.lastMove.to : null, ply: s.ply }); };
  s.sound = () => {};
  s.setFeedback = () => {};
  s.openScreen = () => {}; // no DOM in this test
  s.finish = (success) => { s.solved = true; s.finished = success; };
  s.closePromotion = () => {};
  return s;
}

(async () => {
  // 1. A freshly loaded puzzle has nothing to highlight.
  let s = makeSession([P18, P20], 0);
  s.loadCurrent();
  check('loadCurrent starts the first puzzle', s.game.fen() === P18.fen && s.ply === 0);
  check('loadCurrent leaves lastMove empty', s.lastMove === null, s.lastMove);

  // 2. Solve P18 through the real move/reply flow, then go to the next puzzle.
  s = makeSession([P18, P20], 0);
  s.puzzle = P18;
  s.game = new C.Chess(P18.fen);
  s.applyMove('c3', 'c8', '');
  await wait(600); // Ree8
  s.applyMove('d6', 'd7', '');
  await wait(600); // Rxd7
  s.applyMove('c8', 'e8', '');
  await wait(600); // finish() after 450 ms
  check('P18 is solved', s.solved === true && s.ply === 5, { solved: s.solved, ply: s.ply });
  check('the solved board still highlights the final move', !!s.lastMove && s.lastMove.from === 'c8' && s.lastMove.to === 'e8',
    s.lastMove);

  s.openScreen = () => {};
  s.next();
  check('next() moves to P20', s.index === 1 && s.puzzle === P20, { index: s.index });
  check('the new puzzle has a fresh position', s.game.fen() === P20.fen && s.game.history.length === 0);
  check('the new puzzle is not solved and has no hint', s.solved === false && s.hintArrow === null && s.ply === 0);
  check('lastMove is cleared for the new puzzle', s.lastMove === null, s.lastMove);
  check('selection is cleared for the new puzzle', s.selected === null, s.selected);

  s.refreshBoard();
  check('the first redraw of the new puzzle has no last-move highlight',
    s.renders.length > 0 && s.renders[s.renders.length - 1].last === null, s.renders[s.renders.length - 1]);

  // 3. Loading a puzzle in place also drops stale move state.
  s = makeSession([P18, P20], 0);
  s.loadCurrent();
  s.lastMove = { from: 'c8', to: 'e8' };
  s.selected = 'e8';
  s.index = 1;
  s.loadCurrent();
  check('loadCurrent clears a stale lastMove in place', s.index === 1 && s.lastMove === null,
    { index: s.index, lastMove: s.lastMove });
  check('loadCurrent clears a stale selection in place', s.selected === null, s.selected);

  console.log(`\n${ok} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
