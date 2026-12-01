const path = require('path');

global.window = global;
const appended = [];
const body = {
  appendChild: (el) => { appended.push(el); },
  removeChild: () => {}
};
global.document = {
  addEventListener: () => {},
  readyState: 'loading',
  body,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => {
    const ta = {
      value: '',
      style: {},
      removed: false,
      selected: false,
      setAttribute() {},
      select() { ta.selected = true; },
      setSelectionRange() {},
      remove() { ta.removed = true; }
    };
    return ta;
  },
  execCommand: () => false
};
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
global.GambitUI = { escapeHtml: (s) => String(s) };
global.GambitData = {
  BOTS: [], AVATARS: [], TIME_CONTROLS: [], COUNTRIES: [], PUZZLES: [], LESSONS: [],
  normalizeCpuRating: (v) => v,
  getBot: () => ({ id: 'bot', name: 'Bot', rating: 1200 }),
  getTimeControl: () => ({ id: '5+0', minutes: 5, inc: 0 })
};
global.ChessEngine = {};
global.GambitBoard = {};
global.GambitSound = { enabled: false };
Object.defineProperty(global, 'navigator', {
  value: { clipboard: null, share: null },
  configurable: true,
  writable: true
});

require(path.join(__dirname, '../app/src/main/assets/www/js/app.js'));
const App = global.App;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, JSON.stringify(extra)); }
}

const toasts = [];
App.toast = (msg, type) => { toasts.push({ msg, type }); };

let execResult = false;
let execCalls = 0;
let nativeCalls = 0;
const toastsBefore = () => toasts.length;

function reset() {
  appended.length = 0;
  execCalls = 0;
  execResult = false;
  nativeCalls = 0;
  toasts.length = 0;
  global.navigator = { clipboard: null, share: null };
  delete global.GambitNative;
  global.document.execCommand = () => { execCalls++; return execResult; };
}

(async () => {
  // 1. The Clipboard API works: no fallback is touched.
  reset();
  global.navigator = { clipboard: { writeText: () => Promise.resolve() } };
  global.GambitNative = { copyText: () => { nativeCalls++; } };
  await App.copyText('pgn').then(() => { check('clipboard success resolves', true); },
    () => { check('clipboard success resolves', false); });
  check('clipboard success does not use the fallbacks', execCalls === 0 && nativeCalls === 0,
    { execCalls, nativeCalls });

  // 2. The Clipboard API rejects (permission denied): the textarea path runs.
  reset();
  global.navigator = {
    clipboard: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) }
  };
  execResult = true;
  await App.copyText('pgn').then(() => { check('denied clipboard falls back and resolves', true); },
    () => { check('denied clipboard falls back and resolves', false); });
  check('textarea fallback ran execCommand once', execCalls === 1, { execCalls });
  check('fallback textarea is appended and removed', appended.length === 1 && appended[0].removed === true,
    { appended: appended.length, removed: appended[0] && appended[0].removed });
  check('fallback textarea holds the text', appended[0] && appended[0].value === 'pgn', appended[0] && appended[0].value);

  // 3. The Clipboard API rejects and execCommand fails: the promise rejects.
  reset();
  global.navigator = { clipboard: { writeText: () => Promise.reject(new Error('nope')) } };
  execResult = false;
  let rejected = false;
  await App.copyText('pgn').then(() => {}, () => { rejected = true; });
  check('failed copy rejects', rejected);
  check('failed copy still cleaned up the textarea', appended.length === 1 && appended[0].removed === true);

  // 4. The Clipboard API throws synchronously: same fallback.
  reset();
  global.navigator = { clipboard: { writeText: () => { throw new Error('boom'); } } };
  execResult = true;
  await App.copyText('pgn').then(() => { check('throwing clipboard falls back', true); },
    () => { check('throwing clipboard falls back', false); });
  check('throwing clipboard used the textarea', execCalls === 1);

  // 5. The native bridge is preferred over the textarea.
  reset();
  global.navigator = { clipboard: { writeText: () => Promise.reject(new Error('nope')) } };
  global.GambitNative = { copyText: (t) => { nativeCalls++; check('native bridge receives the text', t === 'pgn'); } };
  await App.copyText('pgn').then(() => {}, () => {});
  check('native bridge is used when the Clipboard API fails', nativeCalls === 1 && execCalls === 0,
    { nativeCalls, execCalls });

  // 6. No Clipboard API at all (http / older WebView): textarea path.
  reset();
  execResult = true;
  await App.copyText('pgn').then(() => { check('no clipboard API still copies', true); },
    () => { check('no clipboard API still copies', false); });
  check('no clipboard API uses execCommand', execCalls === 1);

  // 7. The toast reflects the real result.
  reset();
  global.navigator = { clipboard: { writeText: () => Promise.resolve() } };
  await App.copyTextWithToast('pgn');
  check('success shows a green toast', toasts.length === 1 && toasts[0].type === 'green'
    && /скопирован/.test(toasts[0].msg), toasts);

  reset();
  global.navigator = { clipboard: { writeText: () => Promise.reject(new Error('denied')) } };
  await App.copyTextWithToast('pgn');
  check('failure shows a red toast', toasts.length === 1 && toasts[0].type === 'red'
    && /Не удалось/.test(toasts[0].msg), toasts);

  console.log(`\n${ok} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
