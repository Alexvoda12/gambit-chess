const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../app/src/main/assets/www');
const board = fs.readFileSync(path.join(root, 'js/board.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/app.css'), 'utf8');

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

check('drop copy hides the real destination piece',
  /_applyDropHidden/.test(board) && /classList\.add\('drop-hidden'\)/.test(board));
check('destination piece is revealed when the copy lands',
  /_finishDropAnim/.test(board) && /classList\.remove\('drop-hidden'\)/.test(board));
check('pending drop is cleared before a new gesture',
  /_finishReturn\(\);\s*this\._finishDropAnim\(\);/.test(board));
check('drop animation is ignored when the board flips',
  /orientation:\s*this\.orientation\(\)/.test(board) && /this\.orientation\(\) !== drop\.orientation/.test(board));
check('drop ghost shrink matches its flight',
  /\.drop-ghost \.piece-svg \{[^}]*transition-duration:\s*\.12s/.test(css));
check('hidden destination does not take pointer events',
  /\.board-piece\.drop-hidden \{[^}]*opacity:\s*0[^}]*pointer-events:\s*none/.test(css));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
