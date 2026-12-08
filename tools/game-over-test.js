const fs = require('fs');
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
  U: { escapeHtml: (s) => String(s) },
  D: {},
  C,
  icon: () => '',
  state: { settings: {} },
  ui: {},
  haptic: () => {},
  sound: {}
};

const root = path.join(__dirname, '..');
const featuresPath = path.join(root, 'app/src/main/assets/www/js/features.js');
require(featuresPath);

const features = fs.readFileSync(featuresPath, 'utf8');
const css = fs.readFileSync(path.join(root, 'app/src/main/assets/www/css/app.css'), 'utf8');
const confettiBlock = css.slice(css.indexOf('@keyframes confettiFall'), css.indexOf('/* splash */'));

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

const mateDelay = App.resultRevealDelay('checkmate');
const stalemateDelay = App.resultRevealDelay('stalemate');
const resignDelay = App.resultRevealDelay('resign');

check('mate result waits long enough to inspect the final position', mateDelay >= 2000, mateDelay);
check('stalemate uses the same final-position pause', stalemateDelay === mateDelay, { mateDelay, stalemateDelay });
check('ordinary endings keep a shorter pause', resignDelay > 0 && resignDelay < mateDelay, { resignDelay, mateDelay });
check('endGame uses the reason-aware reveal delay',
  /showGameOver\(score, draw, title, icon, tone\);[\s\S]{0,200}\}, resultRevealDelay\(reason\)\)/.test(features)
    && !/\}, 620\)/.test(features));
check('the status line names the piece that delivered mate',
  features.includes('statusFinalMove(this.endReason, this.lastMove)')
    && features.includes('statusFinalMove(reason, this.lastMove)')
    && features.includes('status-final-move'));
check('piece label names the mating piece and square',
  App.resultMoveLabel({ piece: 'q', to: 'g7' }) === 'ферзь g7');
check('promotion uses the promoted piece in the label',
  App.resultMoveLabel({ piece: 'p', promotion: 'q', to: 'g8' }) === 'ферзь g8');
check('missing last move does not print a label', App.resultMoveLabel(null) === '');

check('confetti has a finite fade-out animation', /forwards/.test(css) && /animation:\s*confettiFall[^;]*forwards/.test(css));
check('confetti travels far enough to clear a tall result card', /translateY\(220vh\)/.test(confettiBlock), confettiBlock);
check('confetti ends fully transparent', /opacity:\s*0\s*;/.test(confettiBlock), confettiBlock);
check('the old viewport-sized fall is gone', !/translateY\(110vh\)/.test(css));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
