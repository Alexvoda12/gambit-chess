const path = require('path');
global.window = global;
const { Chess, Engine, MATE, START_FEN, levelForRating } = require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
global.ChessyOpeningBook = require(path.join(__dirname, '../app/src/main/assets/www/opening-book.json'));
require(path.join(__dirname, '../app/src/main/assets/www/js/review-core.js'));
const Review = global.ChessyReviewCore;
Review.setCommentTemplates(require(path.join(__dirname, '../app/src/main/assets/www/review-templates.json')));
let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

function withRandom(seq, fn) {
  const original = Math.random;
  let i = 0;
  Math.random = () => (i < seq.length ? seq[i++] : 0.5);
  try { return fn(); }
  finally { Math.random = original; }
}

// SAN sequence and undo
const g = new Chess();
const seq = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6', 'c3', 'O-O'];
for (const s of seq) {
  const m = g.move(s);
  if (!m) { check('SAN ' + s, false); break; }
}
check('SAN sequence FEN', g.fen() === 'r1bq1rk1/2p1bppp/p1np1n2/1p2p3/4P3/1BP2N2/PP1P1PPP/RNBQR1K1 w - - 1 9', g.fen());
check('SAN history', g.history.map(m => m.san).join(' ') === 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O', g.history.map(m=>m.san).join(' '));
const beforeUndo = g.fen();
g.undo();
check('Undo', g.fen().includes(' w ') || g.fen().includes(' b '), g.fen());
g.move('O-O');
check('Redo castle', g.fen() === beforeUndo, g.fen());

// Castling SAN must use the same check/mate suffix helper as other moves.
const castleMateK = new Chess('4rkr1/4p1p1/8/8/8/8/8/4K2R w K - 0 1');
const cmk = castleMateK.move('O-O');
check('King-side castling mate SAN', cmk && cmk.san === 'O-O#' && castleMateK.isCheckmate(),
  cmk && cmk.san);
const castleMateQ = new Chess('2rkr3/2p1p3/8/8/8/8/8/R3K3 w Q - 0 1');
const cmq = castleMateQ.move('O-O-O');
check('Queen-side castling mate SAN', cmq && cmq.san === 'O-O-O#' && castleMateQ.isCheckmate(),
  cmq && cmq.san);

// PGN movetext always ends with a result token, including when Result is
// supplied through headers.
const pgnWithResult = new Chess();
pgnWithResult.move('e4');
pgnWithResult.move('e5');
const pgnResultText = pgnWithResult.pgn({ Event: 'Smoke', Result: '1-0' });
check('PGN appends header Result token', pgnResultText.trim().endsWith('1. e4 e5 1-0'), pgnResultText);
const pgnNoMoves = new Chess().pgn({ Result: '1/2-1/2' });
check('PGN emits Result token without moves', pgnNoMoves.trim().endsWith('1/2-1/2'), pgnNoMoves);
const pgnAuto = new Chess();
['f3', 'e5', 'g4', 'Qh4#'].forEach((s) => pgnAuto.move(s));
const pgnAutoText = pgnAuto.pgn({ White: 'A', Black: 'B' });
check('PGN appends game result token', pgnAutoText.trim().endsWith('0-1'), pgnAutoText);

// Checkmate detection (fool's mate)
const f = new Chess();
['f3','e5','g4','Qh4#'].forEach(s => { const m = f.move(s); if(!m) console.log('missing', s); });
check('Fool mate', f.isCheckmate(), f.status());
check('Fool mate result', f.result() === '0-1', f.result());

// Stalemate
const st = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
check('Stalemate', st.isStalemate(), st.status());

// En passant
const ep = new Chess('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
const epm = ep.move('exd6');
check('En passant SAN', epm && epm.san === 'exd6', epm && epm.san);
check('En passant removes pawn', ep.moves().includes('d5d6') === false && ep.fen().startsWith('rnbqkbnr/ppp1pppp/3P4/8'), ep.fen());
const epVerbose = new Chess('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3')
  .moves({ verbose: true }).find((m) => m.flags === 'e');
check('Verbose en passant reports captured pawn', epVerbose && epVerbose.captured === 'p', epVerbose);

// Promotion
const promo = new Chess('8/4P3/8/8/8/8/8/K6k w - - 0 1');
const pm = promo.move('e8=Q');
check('Promotion', pm && promo.get('e8').type === 'q', promo.fen());
check('Promotion SAN', pm && pm.san.startsWith('e8=Q'), pm && pm.san);

// Castling undo
const cu = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
const before = cu.fen();
cu.move('O-O-O');
const after = cu.fen();
cu.undo();
check('Castle undo restores', cu.fen() === before, cu.fen());
cu.move('O-O-O');
check('Castle redo', cu.fen() === after, cu.fen());

// AI mate in 1. Run deterministically at depth 1 (600/800) and depth 2 (1200):
// both must see the mate at the horizon, without random blunders hiding it.
const ai = new Engine();
const mateFen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
for (const rating of [600, 1200]) {
  const t0 = Date.now();
  const res = ai.findBestMove(mateFen, rating, { time: 800, deterministic: true });
  check('AI returns a move at ' + rating, !!(res && res.move), '');
  const mg = new Chess(mateFen);
  const aiMove = res && res.move
    ? mg.move({ from: res.move.from, to: res.move.to, promotion: res.move.promotion ? 'q' : undefined })
    : null;
  check('AI finds Ra8# at ' + rating, aiMove && aiMove.san === 'Ra8#', aiMove && aiMove.san);
  check('AI reports mate score at ' + rating, res && res.score > MATE - 1000, res && res.score);
  console.log('AI info', { rating, score: res && res.score, depth: res && res.depth, nodes: res && res.nodes, time: Date.now() - t0, move: aiMove && aiMove.san });
}

// Quiescence must follow the level flag, not always run at the horizon.
const tacticalFen = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const qe = new Engine();
qe.nodes = 0; qe.timeout = false; qe.killers = [];
const qg = new Chess(tacticalFen);
const staticEval = qe.evaluate(qg);
const noQuiesce = qe.negamax(qg, 0, -MATE, MATE, 0, performance.now() + 1000, true, false);
const noQuiesceNodes = qe.nodes;
qe.nodes = 0; qe.timeout = false; qe.killers = [];
const withQuiesce = qe.negamax(qg, 0, -MATE, MATE, 0, performance.now() + 1000, true, true);
const withQuiesceNodes = qe.nodes;
check('Quiesce disabled uses static evaluation', noQuiesce === staticEval && noQuiesceNodes === 1,
  `score=${noQuiesce} static=${staticEval} nodes=${noQuiesceNodes}`);
check('Quiesce enabled searches tactical continuations', withQuiesceNodes > noQuiesceNodes,
  `nodes=${withQuiesceNodes} vs ${noQuiesceNodes}`);
check('Level quiesce flags match difficulty', levelForRating(1000).quiesce === false
  && levelForRating(1200).quiesce === true);

// King PST selection must use the phase of the whole position, not the
// amount of material encountered so far during the board scan.
const phaseEngine = new Engine();
const blackKingA = new Chess('k7/8/8/8/8/8/1QQQ4/7K w - - 0 1');
const blackKingB = new Chess('1k6/8/8/8/8/8/1QQQ4/7K w - - 0 1');
const blackKingDiff = phaseEngine.evaluate(blackKingB) - phaseEngine.evaluate(blackKingA);
check('King PST uses global phase for black', blackKingDiff === -10, `diff=${blackKingDiff}`);
const whiteKingA = new Chess('7k/8/8/8/8/8/8/K1qqq3 w - - 0 1');
const whiteKingB = new Chess('7k/8/8/8/8/8/8/1Kqqq3 w - - 0 1');
const whiteKingDiff = phaseEngine.evaluate(whiteKingB) - phaseEngine.evaluate(whiteKingA);
check('King PST uses global phase for white', whiteKingDiff === 10, `diff=${whiteKingDiff}`);

// Search must extend positionKeys so repetition checks see the search path.
const searchEngine = new Engine();
const searchGame = new Chess(START_FEN);
const searchRootKeys = searchGame.positionKeys.length;
const originalThreefold = Chess.prototype.isThreefold;
let searchMaxKeys = 0;
Chess.prototype.isThreefold = function () {
  searchMaxKeys = Math.max(searchMaxKeys, this.positionKeys.length);
  return originalThreefold.call(this);
};
try {
  searchEngine.nodes = 0;
  searchEngine.timeout = false;
  searchEngine.killers = [];
  searchEngine.negamax(searchGame, 2, -MATE, MATE, 0, performance.now() + 1000, true, true);
} finally {
  Chess.prototype.isThreefold = originalThreefold;
}
check('Search tracks repetition keys', searchMaxKeys > searchRootKeys,
  `max=${searchMaxKeys} root=${searchRootKeys}`);
check('Search restores repetition keys', searchGame.positionKeys.length === searchRootKeys
  && searchGame.fen() === START_FEN, searchGame.fen());
const searchMoveGame = new Chess(START_FEN);
const searchMove = searchMoveGame.legalMoves()[0];
searchEngine.makeSearchMove(searchMoveGame, searchMove);
check('Search move records a position key',
  searchMoveGame.positionKeys.length === searchRootKeys + 1
  && searchMoveGame.positionKeys[searchMoveGame.positionKeys.length - 1] === searchMoveGame.positionKey());
searchEngine.undoSearchMove(searchMoveGame);
check('Search undo removes the position key',
  searchMoveGame.positionKeys.length === searchRootKeys && searchMoveGame.fen() === START_FEN);

// A repeated search line must become visible to isThreefold().
const repetitionGame = new Chess('7k/8/8/8/8/8/8/K7 w - - 0 1');
const repetitionKey = repetitionGame.positionKey();
repetitionGame.positionKeys = [repetitionKey, repetitionKey];
const repetitionEngine = new Engine();
const repetitionUndo = [];
for (const uci of ['a1b1', 'h8g8', 'b1a1', 'g8h8']) {
  const move = repetitionGame.legalMoves().find((m) => repetitionGame.uci(m) === uci);
  if (!move) break;
  repetitionEngine.makeSearchMove(repetitionGame, move);
  repetitionUndo.push(true);
}
check('Search path reaches threefold repetition',
  repetitionGame.positionKey() === repetitionKey && repetitionGame.isThreefold()
  && repetitionGame.positionKeys.length === 6,
  `keys=${repetitionGame.positionKeys.length} threefold=${repetitionGame.isThreefold()}`);
for (let i = 0; i < repetitionUndo.length; i++) repetitionEngine.undoSearchMove(repetitionGame);
check('Search repetition path is reversible',
  repetitionGame.positionKeys.length === 2 && repetitionGame.fen() === '7k/8/8/8/8/8/8/K7 w - - 0 1',
  repetitionGame.fen());

// Quiescence must include en passant captures, even though captured is empty.
const epQuiesceFen = 'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
const epQuiesceGame = new Chess(epQuiesceFen);
const epQuiesceEngine = new Engine();
epQuiesceEngine.nodes = 0;
epQuiesceEngine.timeout = false;
epQuiesceEngine.killers = [];
const epRootKeys = epQuiesceGame.positionKeys.length;
epQuiesceEngine.quiesce(epQuiesceGame, -MATE, MATE, 3, performance.now() + 1000);
check('Quiescence searches en passant', epQuiesceEngine.nodes > 1, `nodes=${epQuiesceEngine.nodes}`);
check('Quiescence restores en passant position',
  epQuiesceGame.fen() === epQuiesceFen && epQuiesceGame.positionKeys.length === epRootKeys);

// Random beginner moves must actually prefer captures when the roll says so.
const randomEngine = new Engine();
const randomCapture = withRandom([0.1, 0.1, 0], () =>
  randomEngine.findBestMove(tacticalFen, 600, { time: 300 }));
const randomAny = withRandom([0.1, 0.9, 0], () =>
  randomEngine.findBestMove(tacticalFen, 600, { time: 300 }));
check('Random pool prefers captures', !!(randomCapture && randomCapture.move && randomCapture.move.captured),
  randomCapture && randomCapture.move);
check('Random pool can use quiet moves', !!(randomAny && randomAny.move && !randomAny.move.captured),
  randomAny && randomAny.move);

// Controlled blunder must work after a full-depth search and pick a weak
// positional move instead of defaulting to captures.
const blunderEngine = new Engine();
const bestMove = blunderEngine.findBestMove(tacticalFen, 1500, { time: 1000, deterministic: true });
const blunder = withRandom([0.9, 0, 0], () =>
  blunderEngine.findBestMove(tacticalFen, 1500, { time: 1000, deterministic: false }));
const evalAfter = (move) => {
  if (!move) return -Infinity;
  const g2 = new Chess(tacticalFen);
  const made = g2.move({ from: move.from, to: move.to, promotion: move.promotion ? 'q' : undefined });
  return made ? -blunderEngine.evaluate(g2) : -Infinity;
};
const differentMove = bestMove && blunder && blunder.move
  && (bestMove.move.from !== blunder.move.from || bestMove.move.to !== blunder.move.to
    || bestMove.move.promotion !== blunder.move.promotion);
check('Blunder applies after full-depth search', !!(blunder && blunder.depth >= 3),
  blunder && `depth=${blunder.depth}`);
check('Blunder is not the best move', !!differentMove, blunder && blunder.move);
check('Blunder is not capture-biased', !!(blunder && blunder.move && !blunder.move.captured),
  blunder && blunder.move);
check('Blunder picks a weaker static move', evalAfter(blunder && blunder.move) < evalAfter(bestMove && bestMove.move),
  `${evalAfter(blunder && blunder.move)} vs ${evalAfter(bestMove && bestMove.move)}`);

// AI vs AI does not crash
const v = new Chess();
let plies = 0;
while (!v.isGameOver() && plies < 120) {
  const r = ai.findBestMove(v.fen(), plies % 2 === 0 ? 1200 : 1500, { time: 120 });
  if (!r) break;
  const moved = v.move({ from: r.move.from, to: r.move.to, promotion: r.move.promotion ? 'q' : undefined });
  if (!moved) { check('AI legal move', false, r); break; }
  plies++;
}
check('AI game did not crash', plies > 0, 'plies=' + plies + ' status=' + v.status());

const lossTests = [
  [0, 'best'], [0.0001, 'excellent'], [0.02, 'excellent'], [0.02001, 'good'],
  [0.05, 'good'], [0.05001, 'inaccuracy'], [0.10, 'inaccuracy'],
  [0.10001, 'mistake'], [0.20, 'mistake'], [0.20001, 'blunder']
];
for (const [loss, expected] of lossTests) {
  check('Review loss ' + loss + ' => ' + expected, Review.classify(loss).id === expected, Review.classify(loss).id);
}
check('Long games cap depth at 14', Review.effectivePreset('medium', 160).depth === 16
  && Review.effectivePreset('medium', 161).depth === 14);
check('NPS profile thresholds', Review.profileForNps(199999).id === 'weak'
  && Review.profileForNps(200000).id === 'medium'
  && Review.profileForNps(800000).id === 'medium'
  && Review.profileForNps(800001).id === 'powerful');

const reviewBuilt = Review.buildPositions(['a3', 'a6']);
const botPlys = [...Review.requiredPositionPlys(reviewBuilt.positions, reviewBuilt.uciMoves,
  { mode: 'bot', playerColor: 'w' })].sort();
const localPlys = [...Review.requiredPositionPlys(reviewBuilt.positions, reviewBuilt.uciMoves,
  { mode: 'local' })].sort();
check('Bot analysis selects player move positions', JSON.stringify(botPlys) === '[0,1]');
check('Local analysis selects both sides', JSON.stringify(localPlys) === '[0,1,2]');

const currentReviewStub = { version: 3, moveSignature: 'a2a3 a7a6', incomplete: false };
check('Review matches current moves', Review.reviewMatchesMoves(currentReviewStub, ['a3', 'a6']) === true);
check('Review rejects changed moves', Review.reviewMatchesMoves(currentReviewStub, ['a4', 'a6']) === false);
check('Review rejects incomplete analysis',
  Review.reviewMatchesMoves(Object.assign({}, currentReviewStub, { incomplete: true }), ['a3', 'a6']) === false);
check('Legacy review matches current moves',
  Review.reviewMatchesMoves({ version: 3, moveCount: 2, lastUci: 'a7a6', incomplete: false }, ['a3', 'a6']) === true);
check('Legacy incomplete review is rejected',
  Review.reviewMatchesMoves({ version: 3, moveCount: 2, lastUci: 'a7a6', incomplete: true }, ['a3', 'a6']) === false);

const reviewResult = (bestMove, score) => ({ bestMove, depth: 18,
  multipv: [{ rank: 1, depth: 18, scoreType: 'cp', score: score || 0, pv: [bestMove] }] });
const botReview = Review.computeReview({ record: { id: 'review-bot', mode: 'bot', playerColor: 'w' },
  positions: reviewBuilt.positions, uciMoves: reviewBuilt.uciMoves,
  resultsByPly: new Map([[0, reviewResult('a2a3')], [1, reviewResult('a7a6')]]) });
check('Bot review omits opponent move', botReview.moves[1].category === null && botReview.moves[1].accuracy === null);
check('Bot accuracy only covers player', botReview.accuracy.w === 100 && botReview.accuracy.b === null);
check('Bot review has template comment', botReview.moves[0].comment.length > 0);
check('Unanalyzed opponent position is not incomplete', botReview.incomplete === false);
const tacticalComment = Review.buildComment({ category: 'mistake', categoryLabel: 'ошибка', color: 'w',
  san: 'a3', loss: 0.15, bestSan: 'axb4', bestCapture: 'p', bestGivesCheck: false,
  replySan: 'Rxa3', replyCapture: 'p', replyGivesCheck: false }, { mode: 'local', playerColor: 'w' });
check('Coach explains consequence and alternative', tacticalComment.includes('Rxa3')
  && tacticalComment.includes('axb4') && tacticalComment.includes('забрать пешку'));

const localReview = Review.computeReview({ record: { id: 'review-local', mode: 'local' },
  positions: reviewBuilt.positions, uciMoves: reviewBuilt.uciMoves,
  resultsByPly: new Map([[0, reviewResult('a2a3')], [1, reviewResult('a7a6')], [2, reviewResult('h2h3', 100)]]) });
check('Local review classifies both colors', localReview.moves[0].category === 'best'
  && localReview.moves[1].category === 'mistake');
check('Local accuracy covers both colors', localReview.accuracy.w === 100 && localReview.accuracy.b < 100);

const bookBuilt = Review.buildPositions(['e4']);
const bookReview = Review.computeReview({ record: { id: 'review-book', mode: 'bot', playerColor: 'w' },
  positions: bookBuilt.positions, uciMoves: bookBuilt.uciMoves, resultsByPly: new Map() });
check('Book move skips engine', bookReview.moves[0].category === 'book' && bookReview.incomplete === false);

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
