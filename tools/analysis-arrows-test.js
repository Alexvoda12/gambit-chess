const path = require('path');

global.window = global;
const C = require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
require(path.join(__dirname, '../app/src/main/assets/www/js/analysis-arrows.js'));
const A = global.ChessyAnalysisArrows;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}
function arrows(fen, options) {
  return A.threats(new C.Chess(fen), options);
}
function edge(list) {
  return list.map((a) => a.from + a.to).join(',');
}

check('start position has no tactical threats', arrows(C.START_FEN).length === 0);
check('a queen attacked by a bishop is marked', edge(arrows('4k3/8/8/8/8/2b5/3Q4/4K3 w - - 0 1')) === 'c3d2');
check('an undefended queen is marked', edge(arrows('4k3/8/8/2b5/8/8/5Q2/K7 w - - 0 1')) === 'c5f2');
check('an equal defended piece is not marked', arrows('4k3/8/5n2/8/4N3/3P4/8/4K3 w - - 0 1').length === 0);
check('an equal undefended piece is marked', edge(arrows('4k3/8/5n2/8/4N3/8/8/4K3 w - - 0 1')) === 'f6e4');
check('a rook attacked by a bishop is marked', edge(arrows('4k3/8/8/8/8/8/1b6/2R1K3 w - - 0 1')) === 'b2c1');
check('threats follow the side that is not to move', edge(arrows('4k3/8/8/2B5/8/8/5q2/K7 b - - 0 1')) === 'c5f2');
check('terminal positions have no arrows', arrows('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1').length === 0);

const g = new C.Chess('4k3/8/8/2b5/8/8/5Q2/K7 w - - 0 1');
const before = edge(A.threats(g));
g.move('f2f3');
const after = edge(A.threats(g));
check('threats are recalculated after the position changes', before === 'c5f2' && after === '', { before, after });

const merged = A.merge(
  { from: 'e2', to: 'e4', color: A.colors.best },
  [{ from: 'e2', to: 'e4', color: A.colors.threat }, { from: 'g1', to: 'f3', color: A.colors.threat }]
);
check('merged arrows keep one edge and preserve the best move first',
  merged.length === 2 && merged[0].color === A.colors.best && merged[1].from === 'g1', merged);
const reversed = A.merge(
  { from: 'f2', to: 'c5', color: A.colors.best },
  [{ from: 'c5', to: 'f2', color: A.colors.threat }]
);
check('a threat answered by the best capture is not drawn twice',
  reversed.length === 1 && reversed[0].color === A.colors.best, reversed);

const best = A.bestFromReview({ positions: [{ bestMove: 'e2e4' }] }, 0);
check('review best move becomes a green suggestion', best && best.from === 'e2' && best.to === 'e4' && best.color === A.colors.best, best);
check('missing review best move is null', A.bestFromReview({ positions: [{}] }, 0) === null);

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
