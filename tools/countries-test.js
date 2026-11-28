const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const www = path.join(root, 'app/src/main/assets/www');

global.window = global;
global.GambitLessons = { CHAPTERS: [], LESSONS: [] };
require(path.join(www, 'js/data.js'));
require(path.join(www, 'js/ui.js'));

const D = global.GambitData;
const U = global.GambitUI;
let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}

const countries = D.COUNTRIES || [];
const codes = countries.map((c) => c.code);
const codeSet = new Set(codes);

check('country list has 197 entries', countries.length === 197, countries.length);
check('country codes are unique', codeSet.size === countries.length, `${codeSet.size} unique`);
check('country codes are two-letter uppercase', codes.every((c) => /^[A-Z]{2}$/.test(c)));
check('country names are non-empty', countries.every((c) => c.name && c.name.trim()));
check('Israel is in the country list', codeSet.has('IL'));
check('every bot country is selectable',
  D.BOTS.filter((b) => b.country).every((b) => codeSet.has(b.country)));
check('flag cells cover every country',
  countries.every((c) => Array.isArray(D.FLAG_POS[c.code])));
check('flag grid has 20 columns and 10 rows',
  D.FLAG_COLUMNS === 20 && D.FLAG_ROWS === 10,
  { columns: D.FLAG_COLUMNS, rows: D.FLAG_ROWS });
check('all flag cells fit the sprite',
  countries.every((c) => {
    const p = D.FLAG_POS[c.code];
    return p[0] >= 0 && p[0] < D.FLAG_COLUMNS && p[1] >= 0 && p[1] < D.FLAG_ROWS;
  }));

const israel = U.flagSVG('IL', 20);
check('Israel renders from the sprite', israel.includes('flag-sprite'));
check('Israel uses its own sprite cell', israel.includes('background-position:-320px -28px'), israel);

check('every country flag renders from the sprite',
  countries.every((c) => U.flagSVG(c.code, 20).includes('flag-sprite')));
check('unknown country still gets a safe fallback', U.flagSVG(null, 20).includes('<svg'));

const spritePath = path.join(www, 'img/flags.png');
check('flag sprite file exists', fs.existsSync(spritePath));
if (fs.existsSync(spritePath)) {
  const png = fs.readFileSync(spritePath);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  check('flag sprite dimensions match the grid', width === 2400 && height === 840, { width, height });
}
check('flag license is bundled', fs.existsSync(path.join(www, 'img/flags/LICENSE.txt')));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
