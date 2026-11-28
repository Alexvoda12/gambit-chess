const path = require('path');

function makeElement() {
  return {
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {},
    setAttribute() {},
    remove() {},
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
}

const screensRoot = { appendChild() {} };
global.window = global;
global.document = {
  readyState: 'loading',
  hidden: false,
  addEventListener() {},
  querySelector(selector) { return selector === '#screens' ? screensRoot : null; },
  querySelectorAll() { return []; },
  createElement() {
    const wrap = makeElement();
    wrap.firstElementChild = makeElement();
    return wrap;
  }
};
global.GambitUI = { escapeHtml: (s) => String(s) };
require(path.join(__dirname, '../app/src/main/assets/www/js/app.js'));

const App = global.App;
App.flushDay = () => {};

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

let onCloseCalls = 0;
const handle = App.openScreen('<div></div>', { onClose: () => { onCloseCalls++; } });
const lesson = {
  screen: handle,
  active: true,
  closeCalled: false,
  close() { this.closeCalled = true; this.active = false; }
};
App._lesson = lesson;
App.ui.activeLesson = lesson;

handle.close(true);
check('screen close clears lesson refs', App._lesson === null && App.ui.activeLesson === null,
  { lesson: App._lesson, active: App.ui.activeLesson });
check('screen close detaches the lesson session',
  lesson.active === false && lesson.screen === null && !lesson.closeCalled,
  { active: lesson.active, screen: lesson.screen, closeCalled: lesson.closeCalled });
check('screen close still runs onClose', onCloseCalls === 1, onCloseCalls);
check('screen close removes the screen handle', App.ui.screens.length === 0, App.ui.screens.length);

const otherHandle = App.openScreen('<div></div>', {});
const keptLesson = { screen: otherHandle, active: true };
App._lesson = keptLesson;
App.ui.activeLesson = keptLesson;
const unrelated = App.openScreen('<div></div>', {});
unrelated.close(true);
check('unrelated screen close keeps lesson refs',
  App._lesson === keptLesson && App.ui.activeLesson === keptLesson && keptLesson.active === true);

App._lesson = null;
const activeOnly = { screen: otherHandle, active: true };
App.ui.activeLesson = activeOnly;
otherHandle.close(true);
check('screen close clears activeLesson-only refs',
  App._lesson === null && App.ui.activeLesson === null && activeOnly.screen === null);

(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await sleep(20);
  App.ui.booted = true;
  App.ui.tab = 'home';
  let setTabCalls = [];
  App.setTab = (tab, opts) => {
    setTabCalls.push({ tab, opts });
    App.ui.homeStamp++;
  };

  const lastScreen = App.openScreen('<div></div>', {});
  lastScreen.close(true);
  await sleep(20);
  check('closing the last screen refreshes home',
    setTabCalls.length === 1 && setTabCalls[0].tab === 'home' && setTabCalls[0].opts.keepScroll === true,
    setTabCalls);

  setTabCalls = [];
  const replaced = App.openScreen('<div></div>', {});
  replaced.close(true);
  const replacement = App.openScreen('<div></div>', {});
  await sleep(20);
  check('a replacement screen suppresses the home refresh', setTabCalls.length === 0, setTabCalls);
  replacement.close(true);
  await sleep(20);

  setTabCalls = [];
  const explicit = App.openScreen('<div></div>', {});
  explicit.close(true);
  App.setTab('home', { keepScroll: true });
  await sleep(20);
  check('an explicit home render suppresses a duplicate refresh', setTabCalls.length === 1, setTabCalls);

  console.log(`\n${ok} OK, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
