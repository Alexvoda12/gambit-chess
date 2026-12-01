const path = require('path');
const fs = require('fs');

global.window = global;
require(path.join(__dirname, '../app/src/main/assets/www/js/review-core.js'));
const Core = global.ChessyReviewCore;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, JSON.stringify(extra)); }
}

const { graphPlyAt, GRAPH_W, GRAPH_X0, GRAPH_X1 } = Core;
const TOTAL = 40;
const WIDTH = 320;

// Pixel position of the point for a ply, in a graph that is `width` px wide.
function xAtPly(ply, width = WIDTH, left = 0) {
  const vx = GRAPH_X0 + (ply / TOTAL) * (GRAPH_X1 - GRAPH_X0);
  return left + (vx / GRAPH_W) * width;
}

check('graph geometry matches the SVG viewBox', GRAPH_W === 320 && GRAPH_X0 === 8 && GRAPH_X1 === 312,
  { GRAPH_W, GRAPH_X0, GRAPH_X1 });

// 1. The reported repro: a tap exactly on the left edge of the plot is ply 0.
check('left edge of the plot is ply 0', graphPlyAt(8, 0, WIDTH, TOTAL) === 0,
  graphPlyAt(8, 0, WIDTH, TOTAL));
check('right edge of the plot is ply total', graphPlyAt(312, 0, WIDTH, TOTAL) === TOTAL,
  graphPlyAt(312, 0, WIDTH, TOTAL));
check('the raw pixel formula would have returned ply 1 at that tap',
  Math.round((8 - 0) / WIDTH * TOTAL) === 1);
check('the middle of the plot is the middle ply', graphPlyAt(160, 0, WIDTH, TOTAL) === 20,
  graphPlyAt(160, 0, WIDTH, TOTAL));

// 2. Every point of the curve maps back to its own ply, at several widths.
let roundTrips = 0;
for (const width of [320, 500, 1024]) {
  for (let ply = 0; ply <= TOTAL; ply++) {
    if (graphPlyAt(xAtPly(ply, width), 0, width, TOTAL) === ply) roundTrips++;
  }
}
check('taps on each curve point select the same ply at 320/500/1024 px',
  roundTrips === 3 * (TOTAL + 1), roundTrips);

// 3. The element's horizontal offset (page margins) is respected.
check('click offset is measured from the element left edge',
  graphPlyAt(xAtPly(10, 320, 37), 37, 320, TOTAL) === 10,
  graphPlyAt(xAtPly(10, 320, 37), 37, 320, TOTAL));

// 4. Taps in the padding / outside the element clamp to the ends.
check('tap left of the plot clamps to 0', graphPlyAt(0, 0, WIDTH, TOTAL) === 0);
check('tap right of the plot clamps to total', graphPlyAt(400, 0, WIDTH, TOTAL) === TOTAL);
check('tap on the right padding does not drop the last ply', graphPlyAt(319, 0, WIDTH, TOTAL) === TOTAL);

// 5. Degenerate geometry never throws or returns NaN.
check('zero-width graph returns 0', graphPlyAt(100, 0, 0, TOTAL) === 0);
check('empty review returns 0', graphPlyAt(100, 0, WIDTH, 0) === 0);

// 6. review.js seeks through the helper, not the raw pixel ratio.
const reviewJs = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/www/js/review.js'), 'utf8');
check('review.js seeks with graphPlyAt', /opts\.goTo\(graphPlyAt\(ev\.clientX, r\.left, r\.width, total\)\)/.test(reviewJs));
check('review.js no longer uses the raw pixel ratio for seeking',
  !/\(ev\.clientX - r\.left\) \/ r\.width \* total/.test(reviewJs));
check('review.js draws points with the shared plot geometry',
  /GRAPH_X0 \+ i \/ total \* GRAPH_SPAN/.test(reviewJs) && /const GRAPH_SPAN = GRAPH_X1 - GRAPH_X0/.test(reviewJs));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
