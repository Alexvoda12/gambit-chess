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

function screenWith(moves) {
  const s = Object.create(App.GameScreen.prototype);
  s.game = new C.Chess();
  s.mode = 'bot';
  s.playerColor = 'w';
  for (const uci of moves || []) {
    const m = s.game.move(uci);
    if (!m) throw new Error('illegal test move ' + uci);
  }
  return s;
}

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// 1. Reported line: white takes a pawn and a knight, then promotes on b8.
// 1.b4 a5 2.bxa5 Nf6 3.a6 e6 4.a7 Bd6 5.axb8=Q
const promo = screenWith(['b2b4', 'a7a5', 'b4a5', 'g8f6', 'a5a6', 'e7e6', 'a6a7', 'f8d6', 'a7b8q']);
const promoWhite = promo.captureInfo('w');
const promoBlack = promo.captureInfo('b');
check('promotion: white captured pawn and knight in order', same(promoWhite.caps, ['p', 'n']), promoWhite.caps);
check('promotion: black captured nothing (no phantom pawn)', same(promoBlack.caps, []), promoBlack.caps);
check('promotion: white advantage counts the new queen', promoWhite.adv === 12, promoWhite.adv);
check('promotion: black advantage is the mirror', promoBlack.adv === -12, promoBlack.adv);

// Undo the promotion: the knight comes back, the queen turns into a pawn.
promo.game.undo();
const undone = promo.captureInfo('w');
check('undo restores the captured list', same(undone.caps, ['p']), undone.caps);
check('undo restores the advantage', undone.adv === 1, undone.adv);

// 2. Plain captures without promotion still match the captured material.
const plain = screenWith(['e2e4', 'd7d5', 'e4d5']);
check('plain: captures are listed', same(plain.captureInfo('w').caps, ['p']), plain.captureInfo('w').caps);
check('plain: advantage is one pawn', plain.captureInfo('w').adv === 1, plain.captureInfo('w').adv);
check('plain: loser has no captures', same(plain.captureInfo('b').caps, []), plain.captureInfo('b').caps);
check('plain: loser advantage is negative', plain.captureInfo('b').adv === -1, plain.captureInfo('b').adv);

// 3. En passant is a real capture and must be counted once.
// 1.e4 a6 2.e5 d5 3.exd6 e.p.
const ep = screenWith(['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6']);
check('en passant is counted as a pawn', same(ep.captureInfo('w').caps, ['p']), ep.captureInfo('w').caps);
check('en passant advantage is one pawn', ep.captureInfo('w').adv === 1, ep.captureInfo('w').adv);

// 4. A fresh game has no captures and no advantage.
const fresh = screenWith([]);
check('fresh game: no captures', fresh.captureInfo('w').caps.length === 0 && fresh.captureInfo('b').caps.length === 0);
check('fresh game: advantage is zero', fresh.captureInfo('w').adv === 0 && fresh.captureInfo('b').adv === 0);

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
