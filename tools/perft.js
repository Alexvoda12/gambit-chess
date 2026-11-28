const { Chess } = require('/home/alex/gambit-chess/app/src/main/assets/www/js/engine.js');

function perft(game, depth) {
  if (depth === 0) return 1;
  const moves = game.legalMoves();
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) {
    game.makeMoveInternal(m);
    n += perft(game, depth - 1);
    game.undoMoveInternal();
  }
  return n;
}

const cases = [
  ['startpos', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['pos3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['pos4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['pos5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ['pos6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]]
];

let fail = 0;
for (const [name, fen, expected] of cases) {
  const g = new Chess(fen);
  for (let d = 1; d <= expected.length; d++) {
    const t0 = Date.now();
    const got = perft(g, d);
    const ok = got === expected[d - 1];
    if (!ok) fail++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} d${d}: ${got} expected ${expected[d - 1]} (${Date.now() - t0}ms)`);
  }
}
console.log(fail ? `FAILED: ${fail}` : 'ALL PERFT TESTS PASSED');
process.exit(fail ? 1 : 0);
