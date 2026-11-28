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

const PuzzleSession = App.PuzzleSession;
let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

function makeSession(fen, moves, san) {
  const s = Object.create(PuzzleSession.prototype);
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
  s.refreshBoard = () => {};
  s.sound = () => {};
  s.setFeedback = () => {};
  s.finish = (success) => { s.finished = success; };
  s.closePromotion = () => {};
  return s;
}

let s = makeSession('7k/4P3/8/8/8/8/8/7K w - - 0 1', ['e7e8n'], ['e8=N']);
check('promotionMoves finds all four pieces', s.promotionMoves('e7', 'e8').length === 4,
  s.promotionMoves('e7', 'e8'));

s = makeSession('7k/4P3/8/8/8/8/8/7K w - - 0 1', ['e7e8n'], ['e8=N']);
s.applyMove('e7', 'e8', 'n');
check('expected underpromotion is accepted', s.ply === 1 && s.lastMove && s.lastMove.uci === 'e7e8n',
  { ply: s.ply, last: s.lastMove && s.lastMove.uci, errors: s.errors });

s = makeSession('7k/4P3/8/8/8/8/8/7K w - - 0 1', ['e7e8n'], ['e8=N']);
s.applyMove('e7', 'e8', 'q');
check('different promotion is rejected', s.ply === 0 && s.errors === 1 && !s.lastMove,
  { ply: s.ply, errors: s.errors, last: s.lastMove && s.lastMove.uci });

s = makeSession('7k/4P3/8/8/8/8/8/7K w - - 0 1', ['e7e8n'], ['e8=N']);
let opened = null;
s.openPromotion = (from, to) => { opened = { from, to }; };
s.handleMove('e7', 'e8', { promotion: 'q' });
check('promotion is routed through the picker', !!opened && opened.from === 'e7' && opened.to === 'e8',
  opened);

s = makeSession('8/pP6/k1K5/p7/8/8/8/8 w - - 0 1', ['c6c5'], ['Kc5']);
s.applyMove('b7', 'b8', 'n');
check('alternative underpromotion mate is accepted',
  s.ply === 1 && s.lastMove && s.lastMove.uci === 'b7b8n' && s.lastMove.checkmate,
  { ply: s.ply, last: s.lastMove && s.lastMove.uci, mate: s.lastMove && s.lastMove.checkmate, errors: s.errors });

s = makeSession('8/pP6/k1K5/p7/8/8/8/8 w - - 0 1', ['c6c5'], ['Kc5']);
s.applyMove('b7', 'b8', 'q');
check('alternative queen non-mate is rejected', s.ply === 0 && s.errors === 1,
  { ply: s.ply, errors: s.errors, last: s.lastMove && s.lastMove.uci });

s = makeSession('8/pP6/k1K5/p7/8/8/8/8 w - - 0 1', ['c6c5'], ['Kc5']);
check('alternative mate enumerates every promotion', s.findAlternativeMate('b7', 'b8', '') === 'b7b8n',
  s.findAlternativeMate('b7', 'b8', ''));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
