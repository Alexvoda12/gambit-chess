const path = require('path');

global.window = global;
global.addEventListener = () => {};
global.removeEventListener = () => {};
global.document = {
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  removeEventListener: () => {},
  readyState: 'loading',
  visibilityState: 'visible',
  hidden: false,
  createElement: () => ({
    style: {}, classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {}, setAttribute() {}, remove() {}
  })
};

let storage = {};
global.localStorage = {
  getItem(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; },
  setItem(key, value) { storage[key] = String(value); },
  removeItem(key) { delete storage[key]; },
  clear() { storage = {}; }
};

const C = require(path.join(__dirname, '../app/src/main/assets/www/js/engine.js'));
global.ChessEngine = C;
require(path.join(__dirname, '../app/src/main/assets/www/js/lessons-data.js'));
require(path.join(__dirname, '../app/src/main/assets/www/js/data.js'));

global.GambitUI = {
  escapeHtml: (s) => String(s),
  icon: () => '<svg></svg>',
  reviewIcon: () => '',
  pieceSVG: () => '<svg></svg>',
  avatarSVG: () => '<svg></svg>',
  flagSVG: () => '<svg></svg>',
  processorAvatar: () => '<svg></svg>',
  heroIcon: () => '<svg></svg>'
};
global.GambitBoard = { BoardView: function () {} };
global.GambitSound = { enabled: false };

require(path.join(__dirname, '../app/src/main/assets/www/js/app.js'));
const App = global.App;
const D = global.GambitData;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}
function fresh(overrides) {
  storage = {};
  if (overrides) storage[App.KEY] = JSON.stringify(overrides);
  App.state = App.loadState();
  App.markActivity = () => {};
  return App.state;
}
function baseState() {
  const s = JSON.parse(JSON.stringify(App.state));
  s.stats.lessons = {};
  s.stats.lessonGates = {};
  s.games = [];
  return s;
}
function reload(s) {
  storage[App.KEY] = JSON.stringify(s);
  App.state = App.loadState();
  App.markActivity = () => {};
  return App.state;
}

// ---- Course data integrity ----
const chapters = D.LESSON_CHAPTERS;
const lessons = D.LESSONS;
const gates = chapters.filter((c) => c.gate);
check('course has 10 chapters', chapters.length === 10, chapters.length);
check('course has 55 lessons', lessons.length === 55, lessons.length);
check('course has 9 bot exams', gates.length === 9, gates.length);
const ids = new Set();
let dataErrors = [];
for (const lesson of lessons) {
  if (ids.has(lesson.id)) dataErrors.push('duplicate lesson ' + lesson.id);
  ids.add(lesson.id);
  if (!lesson.chapterId || !D.getChapter(lesson.chapterId)) dataErrors.push(lesson.id + ' bad chapter');
  if (!lesson.title || !Array.isArray(lesson.steps) || !lesson.steps.length) dataErrors.push(lesson.id + ' empty');
  for (const step of lesson.steps || []) {
    if (!['text', 'diagram', 'move', 'line', 'square', 'quiz', 'summary', 'mistake', 'practice'].includes(step.type)) {
      dataErrors.push(lesson.id + ' unknown step ' + step.type);
    }
    if (['move', 'line', 'square'].includes(step.type) && !step.fen) {
      dataErrors.push(lesson.id + ' ' + step.type + ' without FEN');
    }
    if (step.fen) {
      let game;
      try { game = new C.Chess(step.fen); }
      catch (e) { dataErrors.push(lesson.id + ' bad FEN ' + e.message); continue; }
      if (step.type === 'move') {
        const expected = step.solution && step.solution[0];
        const legal = expected && game.moves({ verbose: true }).some((m) => (m.from + m.to + (m.promotion ? (typeof m.promotion === 'string' ? m.promotion : 'pnbrqk'[(m.promotion & 7) - 1]) : '')) === expected);
        if (!legal) dataErrors.push(lesson.id + ' illegal move ' + expected);
      }
      if (step.type === 'line') {
        let lineGame = new C.Chess(step.fen);
        for (const move of step.line || []) {
          const legal = lineGame.moves({ verbose: true }).some((m) => (m.from + m.to + (m.promotion ? (typeof m.promotion === 'string' ? m.promotion : 'pnbrqk'[(m.promotion & 7) - 1]) : '')) === move);
          if (!legal) { dataErrors.push(lesson.id + ' illegal line move ' + move); break; }
          lineGame.move(move);
        }
      }
      if (step.type === 'square' && !/^[a-h][1-8]$/.test(step.target || '')) dataErrors.push(lesson.id + ' bad square');
    }
    if (step.type === 'quiz') {
      if (!Array.isArray(step.options) || step.options.length < 2) dataErrors.push(lesson.id + ' bad quiz options');
      if (!(step.answer >= 0 && step.answer < step.options.length)) dataErrors.push(lesson.id + ' bad quiz answer');
    }
  }
  const types = new Set((lesson.steps || []).map((step) => step.type));
  for (const required of ['quiz', 'summary', 'mistake', 'practice']) {
    if (!types.has(required)) dataErrors.push(lesson.id + ' missing ' + required);
  }
  if (!lesson.steps.some((step) => step.fen)) dataErrors.push(lesson.id + ' no board position');
  if (!lesson.steps.some((step) => ['move', 'line', 'square'].includes(step.type))) {
    dataErrors.push(lesson.id + ' no interactive step');
  }
}
for (const chapter of chapters) {
  const list = D.getChapterLessons(chapter.id);
  if (!list.length) dataErrors.push('empty chapter ' + chapter.id);
  if (chapter.gate) {
    const bot = D.getBot(chapter.gate.botId);
    if (!bot) dataErrors.push('missing gate bot ' + chapter.gate.botId);
    else if (bot.rating !== chapter.gate.rating) dataErrors.push('gate rating mismatch ' + chapter.id);
  }
}
check('all lesson FENs, moves, lines and quizzes are valid', dataErrors.length === 0, dataErrors.slice(0, 8).join(' | '));

// ---- Fresh progress and sequential unlock ----
fresh();
check('fresh state has no completed lessons', App.lessonTotals().done === 0);
check('chapter 1 is unlocked', App.isChapterUnlocked('basics'));
check('chapter 2 is locked before chapter 1', !App.isChapterUnlocked('rules'));
check('first lesson is unlocked', App.isLessonUnlocked('board'));
check('second lesson is locked', !App.isLessonUnlocked('startpos'));
check('fresh current target is the first lesson', App.currentTarget().type === 'lesson' && App.currentTarget().lesson.id === 'board');
App.markLessonDone('board');
check('completing a lesson unlocks the next one', App.isLessonUnlocked('startpos'));
check('current target advances to the next lesson', App.currentTarget().lesson.id === 'startpos');

// Complete chapter 1 -> chapter 2 opens without an exam.
for (const lesson of D.getChapterLessons('basics')) App.markLessonDone(lesson.id);
check('chapter 1 completion opens chapter 2', App.isChapterUnlocked('rules'));
check('chapter 3 still locked before Tim', !App.isChapterUnlocked('first-mates'));
check('chapter 1 has no gate', !D.getChapter('basics').gate);
check('current target is first lesson of chapter 2', App.currentTarget().type === 'lesson' && App.currentTarget().lesson.id === 'check');

// Complete chapter 2 -> Tim exam becomes the target.
for (const lesson of D.getChapterLessons('rules')) App.markLessonDone(lesson.id);
check('chapter 2 completion leaves chapter 3 locked', !App.isChapterUnlocked('first-mates'));
check('current target is Tim exam', App.currentTarget().type === 'gate' && App.currentTarget().chapter.id === 'rules');
check('Tim gate not passed yet', !App.gatePassed('rules'));
check('last chapter 2 lesson points to Tim exam', App.lessonNextTarget(D.getChapterLessons('rules').slice(-1)[0].id).type === 'gate');

// Passing Tim opens chapter 3.
App.passGate('rules', { gameId: 'exam-1', source: 'exam' });
check('Tim gate is persisted', App.gatePassed('rules'));
check('passing Tim opens chapter 3', App.isChapterUnlocked('first-mates'));
check('current target moves into chapter 3', App.currentTarget().type === 'lesson' && App.currentTarget().chapter.id === 'first-mates');

// Gate persistence across reload.
reload(App.state);
check('gate survives reload', App.gatePassed('rules'));
check('chapter 3 remains open after reload', App.isChapterUnlocked('first-mates'));

// ---- Legacy 11-lesson migration ----
const legacy = baseState();
legacy.stats.lessons = {
  board: true, pawn: true, knight: true, sliders: true, royals: true,
  castling: true, enpassant: true, promotion: true, checkmate: true,
  fork: true, opening: true
};
let migrated = reload(legacy);
check('legacy lessons are normalized to objects', migrated.stats.lessons.board && migrated.stats.lessons.board.done === true);
check('legacy sliders maps to bishop and rook', App.isLessonDone('bishop') && App.isLessonDone('rook'));
check('legacy graduate gets chapters 1-2 credit', D.getChapterLessons('basics').every((l) => App.isLessonDone(l.id)) && D.getChapterLessons('rules').every((l) => App.isLessonDone(l.id)));
check('legacy graduate still needs Tim exam', !App.isChapterUnlocked('first-mates') && App.currentTarget().type === 'gate');

// ---- Historical bot wins grant gates ----
const historical = baseState();
historical.games = [{
  id: 'history-900', mode: 'bot', playerColor: 'w', result: '1-0', status: 'finished',
  botId: 'mark', botRating: 900, moves: ['e2e4'], timeId: '10+0', startedAt: 10, updatedAt: 20, finishedAt: 20
}];
let hist = reload(historical);
check('900 win passes Tim', App.gatePassed('rules'));
check('900 win passes Mary', App.gatePassed('first-mates'));
check('900 win passes Mark', App.gatePassed('tactics-1'));
check('900 win does not pass Boris', !App.gatePassed('opening'));
check('historical win records its source', App.gateInfo('rules').source === 'history' && App.gateInfo('rules').gameId === 'history-900');

// A higher-rated win unlocks every lower gate, but not higher ones.
const high = baseState();
high.games = [{
  id: 'history-1800', mode: 'bot', playerColor: 'b', result: '0-1', status: 'finished',
  botId: 'rafael', botRating: 1800, moves: ['e2e4', 'e7e5'], timeId: '10+0', startedAt: 10, updatedAt: 20, finishedAt: 20
}];
reload(high);
check('higher win passes all gates through Rafael', gates.every((c) => App.gatePassed(c.id)));

// Branch, training and friendly wins do not count. Exam wins do.
const excluded = baseState();
excluded.games = [
  { id: 'branch', mode: 'bot', playerColor: 'w', result: '1-0', status: 'finished', botId: 'mark', botRating: 900, branchPly: 4, moves: ['e2e4'], updatedAt: 20 },
  { id: 'training', mode: 'bot', playerColor: 'w', result: '1-0', status: 'finished', botId: 'mark', botRating: 900, training: true, moves: ['e2e4'], updatedAt: 21 },
  { id: 'friendly', mode: 'bot', playerColor: 'w', result: '1-0', status: 'finished', botId: 'mark', botRating: 900, friendly: true, moves: ['e2e4'], updatedAt: 22 }
];
reload(excluded);
check('branch, training and friendly wins do not pass gates', !App.gatePassed('rules') && !App.gatePassed('tactics-1'));
const examWin = baseState();
examWin.games = [{
  id: 'exam-win', mode: 'bot', playerColor: 'w', result: '1-0', status: 'finished',
  botId: 'tim', botRating: 600, exam: true, examChapterId: 'rules', unrated: true,
  moves: ['e2e4'], timeId: '10+0', updatedAt: 30
}];
reload(examWin);
check('exam win is unrated but counts for the gate', App.gatePassed('rules'));

// ---- Data-driven gate and chapter consistency ----
const gateIds = gates.map((c) => c.gate.botId);
check('all gate bots exist', gateIds.every((id) => !!D.getBot(id)), gateIds.join(','));
check('all gate bots have Russian case forms', gateIds.every((id) => {
  const bot = D.getBot(id);
  return !!(bot.nameAcc && bot.nameInstr);
}), gateIds.join(','));
check('bot case helper uses the right forms', App.botCase('tim', 'acc') === 'Тима' && App.botCase('tim', 'instr') === 'Тимом' && App.botCase('mary', 'acc') === 'Мэри');
check('gate ratings are strictly increasing', gates.every((c, i) => i === 0 || c.gate.rating > gates[i - 1].gate.rating));
check('all chapters have unique ids', new Set(chapters.map((c) => c.id)).size === chapters.length);
check('all lessons have unique ids', ids.size === lessons.length);

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
