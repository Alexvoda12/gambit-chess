/* Regression tests for versioned piece assets and the night rook/bishop files. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const www = path.join(root, 'app/src/main/assets/www');

global.window = global;
global.App = { version: '1.3.18' };
require(path.join(www, 'js/ui.js'));

const U = global.GambitUI;
let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(www, 'img/pieces', file))).digest('hex');
const NIGHT_ROOK = 'b5a3788e2eef2961b02848f94e4970c2d4754f942a1e0b01ebf662deb077241b';
const NIGHT_BISHOP = 'c4c1edeba44f33e9b6970a7459ae77e931c52e1ccdbbdb9a720efff9caba19dc';

check('night/wr.png is the rook artwork', sha('night/wr.png') === NIGHT_ROOK, sha('night/wr.png'));
check('night/wb.png is the bishop artwork', sha('night/wb.png') === NIGHT_BISHOP, sha('night/wb.png'));
check('night rook and bishop files are not swapped', sha('night/wr.png') !== sha('night/wb.png'));

const obsidianRook = U.pieceSVG('r', 'w', 'obsidian', 'minimal');
const obsidianBishop = U.pieceSVG('b', 'w', 'obsidian', 'minimal');
const obsidianBlackRook = U.pieceSVG('r', 'b', 'obsidian', 'minimal');
const paperRook = U.pieceSVG('r', 'w', 'paper', 'minimal');
const classicRook = U.pieceSVG('r', 'w', 'obsidian', 'classic');

check('obsidian white rook uses night/wr.png', obsidianRook.includes('img/pieces/night/wr.png'), obsidianRook);
check('obsidian white bishop uses night/wb.png', obsidianBishop.includes('img/pieces/night/wb.png'), obsidianBishop);
check('obsidian black rook uses night/br.png', obsidianBlackRook.includes('img/pieces/night/br.png'), obsidianBlackRook);
check('paper white rook uses day/wr.png', paperRook.includes('img/pieces/day/wr.png'), paperRook);
check('classic rook still uses classic/wr.png', classicRook.includes('img/pieces/classic/wr.png'), classicRook);
check('piece URLs carry the release cache-bust', obsidianRook.includes('?v=1.3.18'), obsidianRook);
check('assetUrl appends a version query', U.assetUrl('img/pieces/night/wr.png') === 'img/pieces/night/wr.png?v=1.3.18', U.assetUrl('img/pieces/night/wr.png'));
global.GambitNative = {};
check('local Android assets keep a clean path', U.assetUrl('img/pieces/night/wr.png') === 'img/pieces/night/wr.png', U.assetUrl('img/pieces/night/wr.png'));
delete global.GambitNative;

console.log(`\n${ok} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
