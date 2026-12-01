const path = require('path');

global.window = global;
require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
const C = global.ChessEngine;
const { parseSquare, squareName } = C.util;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, JSON.stringify(extra)); }
}

// 1. Every real square parses and round-trips.
let valid = 0;
for (const file of 'abcdefgh') {
  for (let rank = 1; rank <= 8; rank++) {
    const name = file + rank;
    const sq = parseSquare(name);
    if (sq >= 0 && squareName(sq) === name) valid++;
  }
}
check('all 64 squares parse and round-trip', valid === 64, valid);

// 2. The reported repro: a non-digit rank must be -1, not NaN.
check("parseSquare('ex') is -1", parseSquare('ex') === -1, parseSquare('ex'));
check('a non-digit rank never returns NaN',
  !Number.isNaN(parseSquare('ex')) && !Number.isNaN(parseSquare('a!')) && !Number.isNaN(parseSquare('h ')),
  [parseSquare('ex'), parseSquare('a!'), parseSquare('h ')]);

// 3. Off-board ranks and files.
for (const bad of ['e0', 'e9', 'a0', 'h9', 'i4', 'j1', '`4', '{4']) {
  check(`parseSquare('${bad}') is -1`, parseSquare(bad) === -1, parseSquare(bad));
}

// 4. Malformed strings, wrong lengths and non-strings.
for (const bad of ['', 'e', 'e4x', 'e44', ' e4', 'e4 ', 'E4', 'A1']) {
  check(`parseSquare(${JSON.stringify(bad)}) is -1`, parseSquare(bad) === -1, parseSquare(bad));
}
for (const bad of [null, undefined, 42, {}, [], ['e', '4']]) {
  check(`parseSquare(${JSON.stringify(bad)}) is -1`, parseSquare(bad) === -1, parseSquare(bad));
}

// 5. The API boundary stays safe: a corrupted FEN/EP or bad square input
//    degrades to "no move" instead of NaN lookups.
const badEp = new C.Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq ex 0 1');
check('a FEN with an invalid en-passant square loads with ep = -1', badEp.ep === -1, badEp.ep);

const g = new C.Chess();
check('move() with an invalid from-square returns null', g.move({ from: 'ex', to: 'e4' }) === null);
check('move() with an invalid to-square returns null', g.move({ from: 'e2', to: 'e9' }) === null);
check('moves({square}) with an invalid square returns no moves', g.moves({ square: 'ex' }).length === 0);
check('the board is unchanged after invalid input', g.fen() === new C.Chess().fen(), g.fen());

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
