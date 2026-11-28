const path = require('path');

global.window = global;
require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
require(path.join(__dirname, '../app/src/main/assets/www/js/review-core.js'));
const ReviewCore = global.ChessyReviewCore;

const PROFILE_KEY = 'chessy-engine-power-profile-v1';
const profile = JSON.stringify({ engine: 'sf19-light-61e7af4bb97d', id: 'medium', nps: 300000 });
global.localStorage = {
  getItem: (key) => key === PROFILE_KEY ? profile : null,
  setItem: () => {}
};
global.App = {
  U: { escapeHtml: (s) => String(s) },
  reviewIcon: () => ''
};
global.fetch = (url) => Promise.resolve({
  ok: true,
  json: () => Promise.resolve(url.indexOf('opening-book') >= 0 ? { lines: [] } : {})
});

const native = {
  requests: [],
  cancelled: [],
  analysisAvailable: () => true,
  analysisStart: (json) => { native.requests.push(JSON.parse(json)); },
  analysisBenchmark: () => {},
  analysisSetDepth: () => {},
  analysisCancel: (id) => { native.cancelled.push(id); }
};
global.GambitNative = native;

const data = new Map();
const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
function request(run) {
  const req = {};
  queueMicrotask(() => {
    try {
      req.result = run();
      if (req.onsuccess) req.onsuccess();
    } catch (e) {
      req.error = e;
      if (req.onerror) req.onerror();
    }
  });
  return req;
}
class FakeObjectStore {
  get(key) { return request(() => clone(data.get(key))); }
  put(value) { data.set(value.gameId, clone(value)); return request(() => value.gameId); }
  getAll() { return request(() => Array.from(data.values(), clone)); }
  delete(key) { data.delete(key); return request(() => undefined); }
  clear() { data.clear(); return request(() => undefined); }
}
class FakeTransaction {
  constructor(mode) {
    this.mode = mode;
    setTimeout(() => { if (this.oncomplete) this.oncomplete(); }, 0);
  }
  objectStore() { return new FakeObjectStore(); }
}
const objectStores = new Set();
const fakeDb = {
  objectStoreNames: { contains: (name) => objectStores.has(name) },
  createObjectStore: (name) => { objectStores.add(name); },
  transaction: (name, mode) => new FakeTransaction(mode || 'readonly'),
  close: () => {}
};
global.indexedDB = {
  open: () => {
    const req = {};
    setTimeout(() => {
      req.result = fakeDb;
      if (req.onupgradeneeded) req.onupgradeneeded();
      if (req.onsuccess) req.onsuccess();
    }, 0);
    return req;
  }
};

require(path.join(__dirname, '../app/src/main/assets/www/js/review.js'));

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeRecord(id) {
  const moves = ['e4', 'e5'];
  const built = ReviewCore.buildPositions(moves);
  return {
    record: { id, mode: 'local', result: '*', moves },
    built
  };
}

(async () => {
  const a = makeRecord('review-auto-a');
  const b = makeRecord('review-auto-b');
  const controllerA = global.ChessyReview.attach({
    gameId: a.record.id, record: a.record, moves: a.record.moves,
    uciMoves: a.built.uciMoves, positions: a.built.positions,
    auto: true, headless: true, getPly: () => 0, goTo: () => {}, update: () => {},
    onDone: () => {}, onError: () => {}
  });
  controllerA.start();
  for (let i = 0; i < 50 && !native.requests.some((r) => r.gameId === a.record.id); i++) await sleep(10);
  const requestA = native.requests.find((r) => r.gameId === a.record.id);
  check('First review starts', !!requestA, native.requests);

  const autoB = global.ChessyReview.autoAnalyze(b.record);
  for (let i = 0; i < 50 && !native.requests.some((r) => r.gameId === b.record.id); i++) await sleep(10);
  const requestB = native.requests.find((r) => r.gameId === b.record.id);
  check('Foreign active review is cancelled', !!requestA && native.cancelled.indexOf(requestA.requestId) >= 0,
    native.cancelled);
  check('New review starts instead of returning null', !!requestB, native.requests);
  check('Active job now belongs to the new game',
    !!global.ChessyReview._active() && global.ChessyReview._active().gameId === b.record.id);

  if (requestB) {
    global.ChessyReview.onNativeEvent(JSON.stringify({
      event: 'done', requestId: requestB.requestId, payload: { cancelled: true }
    }));
  }
  const result = await autoB;
  check('Cancelled replacement resolves without a stale review', result === null, result);
  check('No active job after cancellation', global.ChessyReview.isAnalyzing() === false);

  const c = makeRecord('review-auto-c');
  let startError = null;
  global.ChessyReview.attach({
    gameId: c.record.id, record: c.record, moves: c.record.moves,
    uciMoves: c.built.uciMoves, positions: c.built.positions,
    auto: true, headless: true, shouldStart: () => false,
    getPly: () => 0, goTo: () => {}, update: () => {},
    onDone: () => {}, onError: (message) => { startError = message; }
  }).start();
  await sleep(30);
  check('A closed report does not start a late review',
    !native.requests.some((r) => r.gameId === c.record.id), native.requests);
  check('Cancelled auto-start reports no engine job', startError === 'Разбор отменён', startError);

  const d = makeRecord('review-auto-d');
  global.ChessyReview.attach({
    gameId: d.record.id, record: d.record, moves: d.record.moves,
    uciMoves: d.built.uciMoves, positions: d.built.positions,
    auto: true, headless: true, getPly: () => 0, goTo: () => {}, update: () => {},
    onDone: () => {}, onError: () => {}
  }).start();
  for (let i = 0; i < 50 && !native.requests.some((r) => r.gameId === d.record.id); i++) await sleep(10);
  const requestD = native.requests.find((r) => r.gameId === d.record.id);
  check('clearAll has an active review to cancel', !!requestD, native.requests);
  const clearing = global.ChessyReview.clearAll();
  check('clearAll cancels the active review', !!requestD && native.cancelled.indexOf(requestD.requestId) >= 0,
    native.cancelled);
  await clearing;
  if (requestD) {
    global.ChessyReview.onNativeEvent(JSON.stringify({
      event: 'done', requestId: requestD.requestId, payload: { cancelled: true }
    }));
  }
  await sleep(10);
  check('clearAll leaves no active review', global.ChessyReview.isAnalyzing() === false);

  const e = makeRecord('review-auto-e');
  const progress = [];
  const autoE = global.ChessyReview.autoAnalyze(e.record, {
    onProgress: (p) => progress.push(p)
  });
  for (let i = 0; i < 50 && !native.requests.some((r) => r.gameId === e.record.id); i++) await sleep(10);
  const requestE = native.requests.find((r) => r.gameId === e.record.id);
  check('Auto analysis reports initial progress',
    progress.length > 0 && progress[0] && progress[0].benchmarking === true, progress);
  if (requestE) {
    global.ChessyReview.onNativeEvent(JSON.stringify({
      event: 'progress', requestId: requestE.requestId,
      payload: { done: 1, total: 2, depth: 10, targetDepth: 12 }
    }));
    check('Auto analysis forwards engine progress',
      progress.some((p) => p && p.done === 1 && p.total === 2), progress);
    global.ChessyReview.onNativeEvent(JSON.stringify({
      event: 'done', requestId: requestE.requestId, payload: { cancelled: true }
    }));
  }
  const resultE = await autoE;
  check('Auto analysis progress is cleared on cancellation',
    resultE === null && progress[progress.length - 1] === null, progress);

  console.log(`\n${ok} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
