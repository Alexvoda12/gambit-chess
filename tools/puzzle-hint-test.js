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

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, JSON.stringify(extra)); }
}

// Puzzle P18 ("Проходная пешка"): 1.Rc8 Ree8 2.d7 Rxd7 3.Rxe8+
const P18_FEN = '3r2k1/6pp/3P1p2/8/4r3/2R3P1/7P/2R3K1 w - - 1 44';
const P18_MOVES = ['c3c8', 'e4e8', 'd6d7', 'd8d7', 'c8e8'];
const P18_SAN = 'Rc8 Ree8 d7 Rxd7 Rxe8+';

function makeSession(fen, moves, san) {
  const s = Object.create(App.PuzzleSession.prototype);
  s.puzzle = { id: 'test', fen, moves, san, side: 'w', rating: 1000, tag: 'test' };
  s.list = [s.puzzle];
  s.index = 0;
  s.game = new C.Chess(fen);
  s.ply = 0;
  s.solved = false;
  s.busy = false;
  s.errors = 0;
  s.active = true;
  s.screen = { el: { querySelector: () => null } };
  s.board = { flash() {} };
  s.hintArrow = null;
  s.usedHint = false;
  s.renders = [];
  s.refreshBoard = () => { s.renders.push(s.hintArrow ? { from: s.hintArrow.from, to: s.hintArrow.to } : null); };
  s.sound = () => {};
  s.setFeedback = () => {};
  s.finish = (success) => { s.finished = success; };
  s.closePromotion = () => {};
  return s;
}

(async () => {
  // 1. The hint is cleared by the correct move itself, not only by finish().
  let s = makeSession(P18_FEN, P18_MOVES, P18_SAN);
  s.hint();
  check('hint is set for the expected move', s.hintArrow && s.hintArrow.from === 'c3' && s.hintArrow.to === 'c8', s.hintArrow);

  // Pressing the button again must still work: the arrow state must not shadow
  // the hint() method (it used to, so the second press threw a TypeError).
  let secondHintOk = true;
  try { s.hint(); } catch (e) { secondHintOk = false; }
  check('hint can be requested twice', secondHintOk && typeof s.hint === 'function');

  s.renders = [];
  s.applyMove('c3', 'c8', '');
  check('correct move is played', s.ply === 1 && s.lastMove && s.lastMove.uci === 'c3c8',
    { ply: s.ply, last: s.lastMove && s.lastMove.uci });
  check('hint is cleared immediately after the move', s.hintArrow === null, s.hintArrow);
  check('the redraw right after the move has no hint arrow',
    s.renders.length > 0 && s.renders[0] === null, s.renders);

  // 2. The opponent reply does not bring the arrow back.
  await new Promise((resolve) => setTimeout(resolve, 700));
  check('opponent replied', s.ply === 2, { ply: s.ply });
  check('hint stays cleared after the opponent reply', s.hintArrow === null, s.hintArrow);
  check('every redraw after the move is hint-free', s.renders.every((r) => r === null), s.renders);

  // 3. A wrong move keeps the hint: it still points at the right move.
  s = makeSession(P18_FEN, P18_MOVES, P18_SAN);
  s.hint();
  s.applyMove('c3', 'c1', '');
  check('wrong move is rejected', s.ply === 0 && s.errors === 1, { ply: s.ply, errors: s.errors });
  check('wrong move keeps the hint', s.hintArrow && s.hintArrow.from === 'c3' && s.hintArrow.to === 'c8', s.hintArrow);

  // 4. A new turn can ask for a hint again and gets the next move.
  s.applyMove('c3', 'c8', '');
  check('second move started', s.ply === 1, s.ply);
  s.hint();
  check('the next hint waits for the opponent reply', s.hintArrow && s.hintArrow.from === 'e4' && s.hintArrow.to === 'e8', s.hintArrow);

  // 5. A promotion chosen in the picker also clears the hint.
  s = makeSession('7k/4P3/8/8/8/8/8/7K w - - 0 1', ['e7e8n'], 'e8=N');
  s.hint();
  check('promotion hint points at e7-e8', s.hintArrow && s.hintArrow.from === 'e7' && s.hintArrow.to === 'e8', s.hintArrow);
  s.applyMove('e7', 'e8', 'n');
  check('promotion move clears the hint', s.ply === 1 && s.hintArrow === null, { ply: s.ply, hint: s.hintArrow });

  console.log(`\n${ok} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
