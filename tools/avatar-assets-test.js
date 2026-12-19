/* Regression tests for the upscaled opponent/profile portraits. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const www = path.join(root, 'app/src/main/assets/www');
const avatarDir = path.join(www, 'img/avatars');

global.window = global;
global.App = { version: '1.3.23' };
require(path.join(www, 'js/ui.js'));
require(path.join(www, 'js/data.js'));

const U = global.GambitUI;
const D = global.GambitData;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}

function readPngHeader(file) {
  const buf = fs.readFileSync(file);
  const signature = buf.subarray(0, 8).toString('hex');
  if (signature !== '89504e470d0a1a0a') return null;
  // The first chunk is always IHDR: length, type, width, height, bit depth, colour type.
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25]
  };
}

const expected = Array.from({ length: 16 }, (_, i) => 'human' + String(i + 1).padStart(2, '0') + '.png');
const hashes = new Set();

check('data.js exposes 16 profile/opponent portraits', D.AVATARS.length === 16, D.AVATARS.length);
check('data.js portrait paths match the asset files',
  D.AVATARS.every((a, i) => a.src === 'img/avatars/' + expected[i]),
  D.AVATARS.map((a) => a.src).join(', '));

for (const name of expected) {
  const file = path.join(avatarDir, name);
  const exists = fs.existsSync(file);
  check(name + ' exists', exists);
  if (!exists) continue;

  const header = readPngHeader(file);
  check(name + ' is a PNG', !!header, header);
  if (!header) continue;

  check(name + ' is 512x640', header.width === 512 && header.height === 640,
    header.width + 'x' + header.height);
  check(name + ' is 8-bit RGBA', header.bitDepth === 8 && header.colorType === 6,
    'depth ' + header.bitDepth + ', colour type ' + header.colorType);

  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  check(name + ' is not a duplicate', !hashes.has(hash), hash);
  hashes.add(hash);
}

const mittens = D.BOTS.find((b) => b.id === 'mittens');
check('Mittens is a separate special bot with a kitten portrait', !!mittens
  && mittens.isSpecial === true && !mittens.isProcessor
  && mittens.avatarSrc === 'img/avatars/mittens.png' && mittens.avatar === 16
  && mittens.avatarSrcRed === 'img/avatars/mittens-red.png' && mittens.rating === 300);
const kittenRed = path.join(avatarDir, 'mittens-red.png');
check('Mittens red-eyed Patricia portrait exists', fs.existsSync(kittenRed));
if (fs.existsSync(kittenRed)) {
  const header = readPngHeader(kittenRed);
  check('Mittens red-eyed portrait is 512x640 8-bit RGBA', !!header
    && header.width === 512 && header.height === 640
    && header.bitDepth === 8 && header.colorType === 6, header);
}
const kittenFile = path.join(avatarDir, 'mittens.png');
check('Mittens kitten portrait exists', fs.existsSync(kittenFile));
if (fs.existsSync(kittenFile)) {
  const header = readPngHeader(kittenFile);
  check('Mittens kitten portrait is 512x640 8-bit RGBA', !!header
    && header.width === 512 && header.height === 640
    && header.bitDepth === 8 && header.colorType === 6, header);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(kittenFile)).digest('hex');
  check('Mittens kitten portrait is unique', !hashes.has(hash), hash);
}
const watchKitten = path.join(root, 'wear/src/main/assets/avatars/mittens.png');
check('Watch bundles the same kitten portrait', fs.existsSync(watchKitten));
if (fs.existsSync(watchKitten)) {
  const header = readPngHeader(watchKitten);
  check('Watch kitten portrait is 128x160 8-bit RGBA', !!header
    && header.width === 128 && header.height === 160
    && header.bitDepth === 8 && header.colorType === 6, header);
}

const avatarHTML = U.avatarSVG({ src: 'img/avatars/human01.png' });
check('portrait URLs carry the release cache-bust', avatarHTML.includes('img/avatars/human01.png?v=1.3.23'), avatarHTML);
global.GambitNative = {};
check('portraits keep a clean path in the APK', U.avatarSVG({ src: 'img/avatars/human01.png' }).includes('src="img/avatars/human01.png"'), U.avatarSVG({ src: 'img/avatars/human01.png' }));
delete global.GambitNative;

console.log(`\n${ok} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
