const path = require('path');

global.window = global;
require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
require(path.join(__dirname, '../app/src/main/assets/www/js/review-core.js'));
global.App = {
  U: { escapeHtml: (s) => String(s) },
  reviewIcon: () => ''
};
global.GambitNative = { analysisAvailable: () => false };
global.localStorage = {
  getItem: () => null,
  setItem: () => {}
};

let writes = 0;
let lastMode = null;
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
  put(value) { writes++; data.set(value.gameId, clone(value)); return request(() => value.gameId); }
  getAll() { return request(() => Array.from(data.values(), clone)); }
  delete(key) { writes++; data.delete(key); return request(() => undefined); }
  clear() { writes++; data.clear(); return request(() => undefined); }
}

class FakeTransaction {
  constructor(mode) {
    lastMode = mode;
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

(async () => {
  const store = global.ChessyReview._store;
  await store.put({ gameId: 'review-store-1', version: 3, moveSignature: 'a2a3', incomplete: false });
  writes = 0;
  lastMode = null;
  const first = await store.get('review-store-1');
  check('Store.get uses a readonly transaction', lastMode === 'readonly', lastMode);
  check('Store.get does not write', writes === 0, writes);
  check('Store.get returns the review', !!first && first.gameId === 'review-store-1');
  const accessed = first && first.lastAccessedAt;
  await new Promise((resolve) => setTimeout(resolve, 10));
  const second = await store.get('review-store-1');
  check('Store.get does not bump lastAccessedAt', !!second && second.lastAccessedAt === accessed,
    second && `${second.lastAccessedAt} vs ${accessed}`);
  writes = 0;
  await store.touch('review-store-1');
  check('Store.touch writes the timestamp', writes > 0, writes);
  const touched = await store.get('review-store-1');
  check('Store.touch updates lastAccessedAt', !!touched && touched.lastAccessedAt > accessed,
    touched && `${touched.lastAccessedAt} vs ${accessed}`);
  check('Store.get remains readonly after touch', lastMode === 'readonly', lastMode);

  await store.put({ gameId: 'review-store-clear-a', version: 3, moveSignature: 'a2a3', incomplete: false });
  await store.put({ gameId: 'review-store-clear-b', version: 3, moveSignature: 'a2a3', incomplete: false });
  await store.clear();
  check('Store.clear removes all stored reviews',
    (await store.get('review-store-clear-a')) === null && (await store.get('review-store-clear-b')) === null);

  await store.put({ gameId: 'review-store-clear-c', version: 3, moveSignature: 'a2a3', incomplete: false });
  await global.ChessyReview.clearAll();
  check('ChessyReview.clearAll removes all stored reviews',
    (await store.get('review-store-clear-c')) === null);

  console.log(`\n${ok} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
