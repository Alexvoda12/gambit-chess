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

// The worker client attaches itself to App, exactly like in index.html.
require(path.join(__dirname, '../app/src/main/assets/www/js/engine-client.js'));
require(path.join(__dirname, '../app/src/main/assets/www/js/features.js'));

let engineCalls = 0;
const RealEngine = C.Engine;
C.Engine = function (...args) {
  engineCalls++;
  return new RealEngine(...args);
};

class FakeWorker {
  constructor(url) {
    this.url = url;
    this.terminated = false;
    this.message = null;
    this.onmessage = null;
    this.onerror = null;
    FakeWorker.last = this;
    FakeWorker.created++;
  }
  postMessage(message) { this.message = message; }
  terminate() { this.terminated = true; }
}
FakeWorker.created = 0;
FakeWorker.last = null;
global.Worker = FakeWorker;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Black to move, so maybeBot() is allowed to reply.
const FEN_AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

function makeBot() {
  const s = Object.create(App.GameScreen.prototype);
  s.mode = 'bot';
  s.playerColor = 'w';
  s.game = new C.Chess(FEN_AFTER_E4);
  s.bot = { id: 'magnus', rating: 2800, name: 'Магнус' };
  s.over = false;
  s.thinking = false;
  s.paused = false;
  s.pauseDepth = 0;
  s.active = true;
  s.token = 0;
  s.botTimer = 0;
  s.botSearch = null;
  s.clocks = null;
  s.clockStarted = false;
  s.screen = { el: { dataset: {}, querySelector: () => null } };
  s.board = { setInteractive() {} };
  s.made = [];
  s.renderStatus = () => {};
  s.renderAll = () => {};
  s.makeMove = (uci) => { s.made.push(uci); };
  s.settleClock = () => false;
  s.cancelHint = () => {};
  s.updatePlayers = () => {};
  s.updateClocks = () => {};
  s.lastTick = 0;
  return s;
}

(async () => {
  check('engine client is attached to App', typeof App.engineSearch === 'function');

  // 1. The bot search is posted to a worker, never run on the UI thread.
  const first = makeBot();
  first.maybeBot();
  check('bot reply is scheduled', !!first.botTimer && first.thinking, { timer: !!first.botTimer, thinking: first.thinking });
  check('board is locked while the bot thinks', first.thinking === true);
  await wait(600);
  check('no synchronous engine call on the UI thread', engineCalls === 0, { engineCalls });
  const w1 = FakeWorker.last;
  check('a search request reached the worker', !!w1 && !!w1.message && w1.message.type === 'search'
    && w1.message.rating === 2800 && w1.message.fen === FEN_AFTER_E4, w1 && w1.message);
  w1.onmessage({ data: { id: w1.message.id, ok: true, uci: 'e7e5', from: 'e7', to: 'e5' } });
  await wait(20);
  check('worker reply is applied as a move', first.made.length === 1 && first.made[0] === 'e7e5', first.made);
  check('bot stops thinking after the reply', first.thinking === false && !first.botSearch);

  // 2. Opening the menu (pause) cancels the running search.
  const second = makeBot();
  second.maybeBot();
  await wait(600);
  const w2 = FakeWorker.last;
  const secondId = w2.message.id;
  second.pause();
  check('pause cancels the search and unlocks the status', w2.terminated && !second.botSearch && !second.thinking,
    { terminated: w2.terminated, search: !!second.botSearch, thinking: second.thinking });
  w2.onmessage({ data: { id: secondId, ok: true, uci: 'e7e5', from: 'e7', to: 'e5' } });
  await wait(20);
  check('late reply after pause is ignored', second.made.length === 0, second.made);

  // 3. A failed search still produces a legal move instead of stalling.
  const third = makeBot();
  third.maybeBot();
  await wait(600);
  const w3 = FakeWorker.last;
  w3.onmessage({ data: { id: w3.message.id, ok: false } });
  await wait(20);
  check('failed search falls back to a legal move', third.made.length === 1, third.made);
  check('fallback move is legal', third.made.length === 1 && !!new C.Chess(FEN_AFTER_E4).move(third.made[0]), third.made);

  // 4. On Android the bot uses native Stockfish and the same strength curve as
  //    the watch. There must be no artificial 280-500 ms pause before it starts.
  const nativeCalls = [];
  global.GambitNative = {
    botAvailable: () => true,
    botSearchStart: (json) => nativeCalls.push(JSON.parse(json)),
    botSearchCancel: () => {}
  };
  const nativeStartedAt = Date.now();
  const fourth = makeBot();
  fourth.maybeBot();
  await wait(30);
  check('native Stockfish starts without a thinking pause',
    nativeCalls.length === 1 && Date.now() - nativeStartedAt < 250, nativeCalls);
  const request = nativeCalls[0] || {};
  check('phone 2800 matches the watch Stockfish curve',
    request.depth === 14 && request.movetime === 1880 && request.skill === 20, request);
  const lowStrength = global.GambitEngine.nativeStrength(600);
  const midStrength = global.GambitEngine.nativeStrength(1200);
  check('weak bots get a low Stockfish Skill Level',
    lowStrength.skill === 0 && lowStrength.depth === 2 && midStrength.skill === 5, { lowStrength, midStrength });
  const beforeNativeWorkers = FakeWorker.created;
  global.GambitEngine.onNativeEvent(JSON.stringify({
    event: 'position',
    requestId: request.requestId,
    payload: { bestMove: 'e7e5', depth: 14 }
  }));
  await wait(20);
  check('native Stockfish reply is applied as a move',
    fourth.made.length === 1 && fourth.made[0] === 'e7e5', fourth.made);
  check('native reply does not start a JS worker',
    FakeWorker.created === beforeNativeWorkers, FakeWorker.created);

  // 5. Mittens (special bot) throws the first 20 moves at 300 with MultiPV
  //    for the aggressive selector, then snaps to Patricia on move 21.
  const realRandom = Math.random;
  Math.random = () => 0.999;
  const makeMittens = (game) => {
    const s = makeBot();
    s.bot = { id: 'mittens', name: 'Миттенс', rating: 300, isSpecial: true };
    if (game) s.game = game;
    return s;
  };
  nativeCalls.length = 0;
  const mittensFirst = makeMittens();
  mittensFirst.maybeBot();
  await wait(30);
  const mittensFirstRequest = nativeCalls[0] || {};
  check('Mittens starts very weak (300) and asks for 5 candidate lines',
    mittensFirstRequest.depth === 1 && mittensFirstRequest.movetime === 80
      && mittensFirstRequest.skill === 0 && mittensFirstRequest.multipv === 5,
    mittensFirstRequest);
  const mittensGame = new C.Chess();
  const shuffle = [];
  for (let i = 0; i < 10; i++) shuffle.push('g1f3', 'g8f6', 'f3g1', 'f6g8');
  shuffle.push('g1f3');
  for (const uci of shuffle) {
    if (!mittensGame.move(uci)) throw new Error('bad test move ' + uci);
  }
  nativeCalls.length = 0;
  const mittensLate = makeMittens(mittensGame);
  mittensLate.maybeBot();
  await wait(30);
  const mittensLateRequest = nativeCalls[0] || {};
  check('Mittens reaches Patricia strength on its 21st move (after 20 weak moves)',
    mittensLateRequest.depth === 14 && mittensLateRequest.movetime === 1880
      && mittensLateRequest.skill === 20 && mittensLateRequest.multipv === 5,
    mittensLateRequest);
  Math.random = realRandom;
  delete global.GambitNative;

  console.log(`\n${ok} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
