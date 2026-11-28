const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const { Chess, Engine, util } = require(path.join(ROOT, 'app/src/main/assets/www/js/engine.js'));

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
}

const inputPath = path.resolve(
  argValue('--input') || process.argv[2] || process.env.PUZZLE_CANDIDATES || path.join(__dirname, 'puzzle_candidates.json')
);
const outputPath = path.resolve(
  argValue('--output') || process.argv[3] || process.env.PUZZLE_SELECTED || path.join(__dirname, 'puzzle_selected.json')
);

function material(game, color) {
  let sum = 0;
  for (let s = 0; s < 128; s++) {
    if (s & 0x88) { s += 7; continue; }
    const p = game.board[s];
    if (!p) continue;
    if ((p >= 8 ? 'b' : 'w') === color && (p & 7) > 0) {
      const t = p & 7;
      sum += t === 6 ? 0 : [0, 1, 3, 3, 5, 9, 0][t];
    }
  }
  return sum;
}

function checkLine(entry) {
  if (!entry || !entry.fen || !Array.isArray(entry.moves) || !entry.moves.length) return null;
  const game = new Chess(entry.fen);
  const setup = game.move(entry.moves[0]);
  if (!setup) return null;
  const solverSide = game.turn();
  const postFen = game.fen();
  const solverMoves = entry.moves.slice(1);
  const san = [];
  const beforeMat = material(game, solverSide);
  for (const uci of solverMoves) {
    const m = game.move(uci);
    if (!m) return null;
    san.push(m.san);
  }
  const afterMat = material(game, solverSide);
  return { postFen, solverSide, solverMoves, san, game, beforeMat, afterMat, setupSan: setup.san };
}

function goodFor(category, entry) {
  const c = checkLine(entry);
  if (!c) return null;
  const game = c.game;
  const mate = game.isCheckmate();
  if (category === 'mate1' || category === 'mate2') {
    if (!mate) return null;
    if (category === 'mate1' && c.solverMoves.length !== 1) return null;
    if (category === 'mate2' && c.solverMoves.length !== 3) return null;
    return Object.assign({}, entry, { fen: c.postFen, moves: c.solverMoves, san: c.san, side: c.solverSide });
  }
  // tactical/endgame: engine best move must match, and solver must stay winning.
  const r = engine.findBestMove(c.postFen, 2400, { time: 700, deterministic: true });
  if (!r) return null;
  const uci = (m) => util.squareName(m.from) + util.squareName(m.to) + (m.promotion ? 'pnbrqk'[(m.promotion & 7) - 1] : '');
  const expected = c.solverMoves[0];
  if (uci(r.move) !== expected) return null;
  const g2 = new Chess(game.fen());
  const ev = engine.evaluate(g2) * (g2.turn() === 'w' ? 1 : -1) * (c.solverSide === 'w' ? 1 : -1);
  if (!mate && ev < 120) return null;
  return Object.assign({}, entry, { fen: c.postFen, moves: c.solverMoves, san: c.san, side: c.solverSide });
}

function loadBuiltinPuzzles() {
  const dataFile = path.join(ROOT, 'app/src/main/assets/www/js/data.js');
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(dataFile, 'utf8'), sandbox, { filename: dataFile });
  const data = sandbox.window.GambitData;
  if (!data || !Array.isArray(data.PUZZLES)) throw new Error('data.js did not expose PUZZLES');
  return data.PUZZLES;
}

function validateBuiltin() {
  console.log('candidate file not found:', inputPath);
  console.log('validating the built-in puzzle set instead');
  const puzzles = loadBuiltinPuzzles();
  let ok = 0, fail = 0;
  for (const entry of puzzles) {
    const game = new Chess(entry.fen);
    const side = game.turn();
    const moves = Array.isArray(entry.moves) ? entry.moves : [];
    const san = [];
    let error = null;
    if (entry.side && entry.side !== side) error = 'side mismatch (' + entry.side + ' != ' + side + ')';
    if (!error && !moves.length) error = 'no moves';
    for (const uci of moves) {
      if (error) break;
      const m = game.move(uci);
      if (!m) error = 'illegal move ' + uci;
      else san.push(m.san);
    }
    const mate = !error && game.isCheckmate();
    if (!error && entry.category === 'mate1' && (!mate || moves.length !== 1)) error = 'mate1 must be one mating move';
    if (!error && entry.category === 'mate2' && (!mate || moves.length !== 3)) error = 'mate2 must be three mating moves';
    if (error) {
      fail++;
      console.log('FAIL', entry.category || '?', entry.id || '?', error);
    } else {
      ok++;
      console.log('OK  ', entry.category || '?', entry.id || '?', san.join(' '));
    }
  }
  console.log(`\n${ok} OK, ${fail} FAIL (built-in puzzles)`);
  if (fail) process.exitCode = 1;
  return fail === 0;
}

function validateCandidates(cand) {
  console.log('reading candidates:', inputPath);
  const targets = { mate1: 7, mate2: 7, tactics: 7, endgame: 7 };
  const out = {};
  let failures = 0;
  for (const cat of Object.keys(targets)) {
    const arr = [];
    const entries = Array.isArray(cand[cat]) ? cand[cat] : [];
    for (const entry of entries) {
      if (arr.length >= targets[cat]) break;
      const good = goodFor(cat, entry);
      if (good) {
        arr.push(good);
        console.log('OK', cat, entry.id, entry.rating, good.san.join(' '));
      } else {
        failures++;
      }
    }
    console.log(cat, 'selected', arr.length);
    out[cat] = arr;
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(out, null, 1));
  console.log('wrote', outputPath);
  if (failures) console.log('skipped', failures, 'invalid candidate(s)');
  const total = Object.values(out).reduce((n, arr) => n + arr.length, 0);
  if (!total) process.exitCode = 1;
}

function main() {
  if (process.argv.includes('--help')) {
    console.log('Usage: node tools/validate-puzzles.js [candidates.json] [selected.json]');
    console.log('Without a candidates file, validates the built-in PUZZLES from data.js.');
    return;
  }
  if (!fs.existsSync(inputPath)) {
    validateBuiltin();
    return;
  }
  const cand = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  validateCandidates(cand);
}

main();
