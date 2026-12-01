const path = require('path');

global.window = global;
global.document = {
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {} })
};

const C = require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
const lessons = [
  { id: 'lesson-a', title: 'Lesson A', steps: [{ type: 'text', text: 'A' }] },
  { id: 'lesson-b', title: 'Lesson B', steps: [{ type: 'text', text: 'B' }] }
];

global.App = {
  U: { escapeHtml: (s) => String(s), pieceSVG: () => '<svg></svg>' },
  D: { PUZZLE_CATEGORIES: [], PUZZLES: [], LESSONS: lessons },
  C,
  icon: () => '',
  state: { settings: {}, stats: { lessons: {} } },
  ui: { screens: [], layers: [], tab: 'lessons' },
  haptic: () => {},
  sound: {},
  save: () => {},
  updateChrome: () => {},
  markActivity: () => {},
  toast: () => {},
  setTab: (tab, opts) => { App.lastTab = tab; App.lastTabOpts = opts || null; },
  closeScreen: () => { App.closeScreenCalled = (App.closeScreenCalled || 0) + 1; },
  openScreen: (html, opts) => {
    const el = { dataset: {}, classList: { add() {}, remove() {} } };
    const handle = {
      el,
      opts,
      close() {
        if (el.dataset.closed) return;
        el.dataset.closed = '1';
        if (opts.onClose) opts.onClose();
        const idx = App.ui.screens.indexOf(handle);
        if (idx >= 0) App.ui.screens.splice(idx, 1);
      }
    };
    App.ui.screens.push(handle);
    return handle;
  }
};
require(path.join(__dirname, '../app/src/main/assets/www/js/features.js'));

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

function reset() {
  App._lesson = null;
  App.ui.activeLesson = null;
  App.ui.screens = [];
  App.closeScreenCalled = 0;
  App.lastTab = null;
  App.lastTabOpts = null;
}

reset();
const first = App.openLesson('lesson-a', 0);
check('openLesson sets session refs', !!first && App._lesson === first && App.ui.activeLesson === first,
  { lesson: !!App._lesson, active: !!App.ui.activeLesson });

App.handleFeatureAction('lesson-close', { dataset: {} });
check('lesson-close clears global session refs',
  App._lesson === null && App.ui.activeLesson === null && first.active === false,
  { lesson: App._lesson, active: App.ui.activeLesson, activeFlag: first.active });
check('lesson-close closes the lesson screen',
  first.screen === null && App.ui.screens.length === 0 && !App.closeScreenCalled,
  { screen: first.screen, screens: App.ui.screens.length, fallback: App.closeScreenCalled });
check('lesson-close keeps the lesson-path scroll position',
  App.lastTab === 'lessons' && !!App.lastTabOpts && App.lastTabOpts.keepScroll === true,
  { tab: App.lastTab, opts: App.lastTabOpts });

reset();
const oldLesson = App.openLesson('lesson-a', 0);
const realSetTimeout = global.setTimeout;
global.setTimeout = (fn) => { fn(); return 0; };
try {
  App.handleFeatureAction('lesson-next-lesson', { dataset: { id: 'lesson-b' } });
} finally {
  global.setTimeout = realSetTimeout;
}
const nextLesson = App._lesson;
check('lesson-next-lesson closes the old session',
  oldLesson.active === false && oldLesson.screen === null && App.ui.screens.length === 1,
  { active: oldLesson.active, screen: oldLesson.screen, screens: App.ui.screens.length });
check('lesson-next-lesson opens and tracks the next session',
  !!nextLesson && nextLesson !== oldLesson && nextLesson.lesson.id === 'lesson-b'
  && App.ui.activeLesson === nextLesson,
  { next: nextLesson && nextLesson.lesson.id, active: App.ui.activeLesson === nextLesson });

reset();
App.handleFeatureAction('lesson-close', { dataset: {} });
check('lesson-close falls back when no session exists', App.closeScreenCalled === 1, App.closeScreenCalled);

const detached = Object.create(App.LessonSession.prototype);
detached.screen = null;
detached.board = { render() { throw new Error('detached board'); } };
let refreshThrew = false;
try { detached.refreshBoard(false); } catch (e) { refreshThrew = true; }
check('detached lesson refresh is ignored', !refreshThrew);

App._lesson = { screen: null, refreshBoard() { throw new Error('stale lesson'); } };
let openBoardsThrew = false;
try { App.refreshOpenBoards(); } catch (e) { openBoardsThrew = true; }
check('refreshOpenBoards ignores stale lesson refs', !openBoardsThrew);
App._lesson = null;

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
