const path = require('path');

global.window = global;
require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
require(path.join(__dirname, '../app/src/main/assets/www/js/review-core.js'));
const ReviewCore = global.ChessyReviewCore;

global.localStorage = {
  getItem: () => null,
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
  constructor() { setTimeout(() => { if (this.oncomplete) this.oncomplete(); }, 0); }
  objectStore() { return new FakeObjectStore(); }
}
const objectStores = new Set();
const fakeDb = {
  objectStoreNames: { contains: (name) => objectStores.has(name) },
  createObjectStore: (name) => { objectStores.add(name); },
  transaction: () => new FakeTransaction(),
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

(async () => {
  const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  const built = ReviewCore.buildPositions(moves);
  const record = { id: 'browser-review', mode: 'bot', playerColor: 'w', result: '0-1', moves };
  let result = null;
  let error = null;
  const done = new Promise((resolve) => {
    global.ChessyReview.attach({
      gameId: record.id, record, moves,
      uciMoves: built.uciMoves, positions: built.positions,
      auto: true, headless: true, getPly: () => 0, goTo: () => {}, update: () => {},
      onDone: (review) => { result = review; resolve(review); },
      onError: (message) => { error = message; resolve(null); }
    }).start();
  });
  const review = await Promise.race([done, sleep(20000).then(() => null)]);
  check('browser review completes without native Stockfish', !!review, error || 'timeout');
  check('browser review reports the local engine', !!review && review.engine === 'Chessy JS', review && review.engine);
  check('browser review stores one PV per position', !!review && review.multipv === 1, review && review.multipv);
  check('browser review marks important moves',
    !!review && review.moves.some((m) => m.category && m.category !== 'book'),
    review && review.moves.map((m) => m.category));
  check('browser review keeps best moves in UCI',
    !!review && /^[a-h][1-8][a-h][1-8]/.test(review.positions[0].bestMove || ''),
    review && review.positions[0].bestMove);
  check('browser review builds key moments',
    !!review && Array.isArray(review.keyMoments.allErrors) && review.keyMoments.allErrors.length > 0,
    review && review.keyMoments);
  check('browser review is saved for the next open', !!review && !!data.get(record.id), data.size);

  console.log(`\n${ok} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
