const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const classNames = new Set();
const rootEl = {
  classList: {
    toggle(name, on) { if (on) classNames.add(name); else classNames.delete(name); }
  },
  dataset: {}
};
global.window = global;
global.document = { documentElement: rootEl, hidden: false };
global.navigator = { hardwareConcurrency: 8, deviceMemory: 8 };
global.localStorage = { getItem: () => null, setItem: () => {} };
global.requestAnimationFrame = () => 0;

require(path.join(root, 'app/src/main/assets/www/js/perf.js'));
const Perf = global.GambitPerf;
const board = fs.readFileSync(path.join(root, 'app/src/main/assets/www/js/board.js'), 'utf8');
const features = fs.readFileSync(path.join(root, 'app/src/main/assets/www/js/features.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app/src/main/assets/www/css/app.css'), 'utf8');
const lowCss = css.slice(css.indexOf('low-end rendering budget'));

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

check('four cores are treated as a low-end device', Perf.classify(4, 8).low === true);
check('two gigabytes are treated as a low-end device', Perf.classify(8, 2).low === true);
check('a normal phone keeps the full effects', Perf.classify(8, 8).low === false);
check('unknown hardware does not downgrade the app', Perf.classify(undefined, undefined).low === false);
Perf.apply(true, 'test');
check('low mode marks the document root', classNames.has('perf-low') && rootEl.dataset.perf === 'low');
Perf.apply(false, 'test');
check('high mode removes the low marker', !classNames.has('perf-low') && rootEl.dataset.perf === 'high');

check('low mode removes the topbar and tabbar backdrop blur',
  lowCss.includes('html.perf-low .topbar') && lowCss.includes('html.perf-low .tabbar')
    && lowCss.includes('backdrop-filter: none'));
check('low mode removes per-piece drop shadows',
  /html\.perf-low \.board-piece \.piece-svg[\s\S]{0,500}?filter:\s*none/.test(lowCss));
check('low mode keeps locked lesson silhouettes',
  /html\.perf-low \.lp-node\.is-locked \.lp-piece[\s\S]{0,120}?filter:\s*brightness\(0\) invert\(1\)/.test(lowCss));
check('low mode stops the infinite lesson-node glow',
  /html\.perf-low \.lesson-node\.current[\s\S]{0,200}?animation:\s*none/.test(lowCss));

const preserve = board.slice(board.indexOf('_renderPreservedPieces(game, oldPieces, last, o) {'), board.indexOf('_drawBadge(badge)'));
check('reused pieces stay attached to the board',
  preserve.includes('keep.add(el)') && preserve.includes('old.remove()')
    && !/this\.piecesEl\.innerHTML\s*=\s*''/.test(preserve));
check('square classes are written only when they change',
  board.includes('el.dataset.state !== cls') && board.includes('el.className = cls'));

check('game moves reuse pieces even with animations off', features.includes('preservePieces: true,'));
check('the move strip scrolls instantly on weak devices',
  features.includes('App.perf && App.perf.low') && features.includes('host.scrollLeft = target'));
check('the live game log writes scrollTop directly',
  features.includes('currentPly >= h.length') && features.includes('host.scrollTop = host.scrollHeight'));
check('open-game saves are delayed longer on weak devices',
  features.includes('App.perf && App.perf.low ? 900 : 320'));
check('the first move starts a real-frame probe',
  features.includes('global.GambitPerf.startFrameProbe'));
check('confetti is lighter on weak devices',
  features.includes('App.perf && App.perf.low ? 12 : 26')
    && features.includes('App.perf && App.perf.low ? 12 : 24'));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
