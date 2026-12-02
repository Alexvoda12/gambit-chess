/* Regression tests for the lesson path model (js/lesson-path.js). */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const www = path.join(root, 'app/src/main/assets/www');

global.window = global;
require(path.join(www, 'js/lessons-data.js'));
require(path.join(www, 'js/lesson-path.js'));

const L = global.GambitLessons;
const LP = global.GambitLessonPath;
const chapters = L.CHAPTERS;
const lessons = L.LESSONS;
let ok = 0;
let fail = 0;

function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}

const lessonsFor = (chapterId) => lessons.filter((lesson) => lesson.chapterId === chapterId);
const done = new Set();
const gates = new Set();

function isChapterUnlocked(chapterId) {
  const index = chapters.findIndex((chapter) => chapter.id === chapterId);
  if (index <= 0) return index === 0;
  const previous = chapters[index - 1];
  const allDone = lessonsFor(previous.id).every((lesson) => done.has(lesson.id));
  return allDone && (!previous.gate || gates.has(previous.id));
}

function isLessonUnlocked(lessonId) {
  const lesson = lessons.find((item) => item.id === lessonId);
  if (!lesson) return false;
  if (!isChapterUnlocked(lesson.chapterId)) return false;
  if (done.has(lessonId)) return true;
  const list = lessonsFor(lesson.chapterId);
  const index = list.findIndex((item) => item.id === lessonId);
  return index <= 0 || done.has(list[index - 1].id);
}

function currentTarget() {
  for (const chapter of chapters) {
    if (!isChapterUnlocked(chapter.id)) break;
    const next = lessonsFor(chapter.id).find((lesson) => !done.has(lesson.id));
    if (next) return { type: 'lesson', lesson: next, chapter };
    if (chapter.gate && !gates.has(chapter.id)) {
      return { type: 'gate', chapter, gate: chapter.gate };
    }
  }
  return { type: 'complete' };
}

function build() {
  return LP.build({
    chapters,
    getLessons: lessonsFor,
    isLessonDone: (id) => done.has(id),
    isLessonUnlocked,
    isChapterUnlocked,
    gatePassed: (id) => gates.has(id),
    target: currentTarget(),
    bonusByChapter: {
      mastery: [
        { bot: 'anna', name: 'Анна', rating: 1950 },
        { bot: 'alexander', name: 'Александр', rating: 2800 }
      ]
    }
  });
}

function allNodes(model) {
  return model.sections.reduce((list, section) => list.concat(section.nodes), []);
}

check('lane wave groups three nodes per side', [0, 1, 2, 3, 4, 5, 6, 7].map(LP.laneAt).join(',') === '0,1,1,1,0,2,2,2',
  [0, 1, 2, 3, 4, 5, 6, 7].map(LP.laneAt).join(','));
check('lane indices stay in range', Array.from({ length: 40 }, (_, i) => LP.laneAt(i)).every((lane) => lane >= 0 && lane <= 2));
check('lane x values stay inside the design width', Array.from({ length: 40 }, (_, i) => LP.xAt(i)).every((x) => x >= LP.LANE_X[2] && x <= LP.LANE_X[1]));
check('the node spacing stays compact', LP.GAP >= 72 && LP.GAP < 84, LP.GAP);
check('tone cycle has seven colours', [0, 1, 2, 3, 4, 5, 6, 7].map(LP.toneAt).join(',') === 'green,blue,purple,gold,teal,red,orange,green');

// ---- Empty course ----
let model = build();
check('course has ten chapters', model.sections.length === 10, model.sections.length);
check('course has 55 lessons', model.total === 55, model.total);
check('course has nine exams', model.gatesTotal === 9, model.gatesTotal);
check('empty course has no progress', model.done === 0 && model.pct === 0 && model.gatesPassed === 0);
check('only the first chapter starts unlocked', model.sections[0].unlocked && model.sections.slice(1).every((s) => !s.unlocked));
check('first node is the current lesson', model.targetNode && model.targetNode.sectionIndex === 0 && model.targetNode.nodeIndex === 0 && model.targetNode.kind === 'lesson');
check('first lesson is current, the rest are locked',
  model.sections[0].nodes[0].state === 'current' &&
  model.sections[0].nodes.slice(1).every((n) => n.state === 'locked'));
check('all exams start locked', allNodes(model).filter((n) => n.kind === 'gate').every((n) => n.state === 'locked'));
check('bonus exams stay hidden before the mastery gate', model.sections.every((s) => s.bonus.length === 0));
check('basics has seven lessons and no gate', model.sections[0].nodes.length === 7 && model.sections[0].nodes.every((n) => n.kind === 'lesson'));
check('rules has seven lessons and a gate', model.sections[1].nodes.length === 8 && model.sections[1].nodes[7].kind === 'gate');
check('first chapter height follows the node count', model.sections[0].height === 76 + 6 * 76 + 58, model.sections[0].height);
check('second chapter height follows the node count', model.sections[1].height === 76 + 7 * 76 + 58, model.sections[1].height);
check('segments connect consecutive nodes', model.sections[1].segments.length === 7 &&
  model.sections[1].segments.every((seg) => /^M -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? C /.test(seg.d)));
check('first segment is not marked done', model.sections[0].segments[0].state === 'todo');
check('lesson x follows the smooth wave', model.sections.every((section) => section.nodes.every((node, i) => node.kind === 'gate' ? node.x === 170 : node.x === LP.xAt(i))));
check('node y follows the gap', model.sections[0].nodes.every((n, i) => n.y === 76 + i * 76));
check('consecutive lessons keep a gentle horizontal step', Math.max.apply(null, model.sections.flatMap((section) => { const lessons = section.nodes.filter((node) => node.kind === 'lesson'); return lessons.slice(1).map((node, i) => Math.abs(node.x - lessons[i].x)); })) <= 62);

// Adjacent trail segments must share a tangent at the node between them.
// The old vertical-tangent control points made a visible kink there.
function segmentParts(d) {
  const nums = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  return { p0: [nums[0], nums[1]], c1: [nums[2], nums[3]], c2: [nums[4], nums[5]], p1: [nums[6], nums[7]] };
}
const parts = model.sections[0].segments.map((segment) => segmentParts(segment.d));
const smoothJoints = parts.slice(1).every((part, i) => {
  const prev = parts[i];
  const node = prev.p1;
  const v1 = [node[0] - prev.c2[0], node[1] - prev.c2[1]];
  const v2 = [part.c1[0] - node[0], part.c1[1] - node[1]];
  const cross = v1[0] * v2[1] - v1[1] * v2[0];
  const dot = v1[0] * v2[0] + v1[1] * v2[1];
  return Math.abs(cross) < 0.5 && dot > 0;
});
check('trail turns smoothly at every node', smoothJoints);

const ids = allNodes(model).filter((n) => n.kind === 'lesson').map((n) => n.id);
check('every lesson appears exactly once', ids.length === 55 && new Set(ids).size === 55);
check('lesson order follows the data', ids.join(',') === lessons.map((l) => l.id).join(','));
check('lesson aria labels name the lesson', allNodes(model).filter((n) => n.kind === 'lesson').every((n) => n.aria.includes(n.title)));
check('lesson numbers restart in every chapter', model.sections.every((s) => s.nodes.filter((n) => n.kind === 'lesson').map((n) => n.number).join(',') === s.nodes.filter((n) => n.kind === 'lesson').map((_, i) => i + 1).join(',')));
check('tones repeat after seven chapters', model.sections[7].tone === 'green' && model.sections[9].tone === 'purple');

// ---- Finish chapter 1, start chapter 2 ----
lessonsFor('basics').forEach((lesson) => done.add(lesson.id));
lessonsFor('rules').slice(0, 3).forEach((lesson) => done.add(lesson.id));
model = build();
check('basics is complete without a gate', model.sections[0].complete && model.sections[0].gatePassed);
check('rules unlocks after basics', model.sections[1].unlocked && !model.sections[2].unlocked);
check('target moves to the fourth rules lesson', model.targetNode && model.targetNode.sectionIndex === 1 && model.targetNode.nodeIndex === 3);
check('first three rules lessons are done', model.sections[1].nodes.slice(0, 3).every((n) => n.state === 'done'));
check('fourth rules lesson is current', model.sections[1].nodes[3].state === 'current');
check('fifth rules lesson is locked', model.sections[1].nodes[4].state === 'locked');
check('trail fills up to the current node', model.sections[1].segments[2].state === 'done' && model.sections[1].segments[3].state === 'todo');
check('progress is counted across chapters', model.done === 10 && model.pct === 18, { done: model.done, pct: model.pct });

// ---- Finish chapter 2 lessons: gate becomes the target ----
lessonsFor('rules').forEach((lesson) => done.add(lesson.id));
model = build();
check('rules gate is the current target', model.targetNode && model.targetNode.kind === 'gate' && model.targetNode.sectionIndex === 1);
check('gate node is centred', model.sections[1].nodes[7].lane === 0 && model.sections[1].nodes[7].x === 170);
check('gate state is current', model.sections[1].nodes[7].state === 'current');
check('trail reaches the gate', model.sections[1].segments[6].state === 'done');
check('chapter is not complete until the exam is passed', !model.sections[1].complete && model.sections[1].active);

// ---- Pass the rules exam ----
gates.add('rules');
model = build();
check('passed gate is marked passed', model.sections[1].nodes[7].state === 'passed');
check('passed chapter is complete', model.sections[1].complete);
check('next chapter unlocks after the exam', model.sections[2].unlocked && model.sections[3].unlocked === false);
check('target moves to the next chapter', model.targetNode && model.targetNode.sectionIndex === 2 && model.targetNode.nodeIndex === 0);
check('passed exams are counted', model.gatesPassed === 1);

// ---- All lessons done, mastery exam still ahead ----
lessons.forEach((lesson) => done.add(lesson.id));
chapters.slice(0, -1).forEach((chapter) => { if (chapter.gate) gates.add(chapter.id); });
model = build();
check('mastery gate is the target', model.targetNode && model.targetNode.kind === 'gate' && model.targetNode.sectionIndex === 9);
check('mastery bonus is still hidden', model.sections[9].bonus.length === 0);
check('all 55 lessons are done', model.done === 55 && model.pct === 100);
check('nine exams total, eight passed', model.gatesTotal === 9 && model.gatesPassed === 8);

// ---- Finish the whole course ----
gates.add('mastery');
model = build();
check('course reports complete', model.complete === true && model.targetNode === null);
check('all chapters are complete', model.sections.every((s) => s.complete));
check('all exams are passed', model.gatesPassed === 9);
check('mastery bonus exams appear', model.sections[9].bonus.length === 2 &&
  model.sections[9].bonus.every((b) => b.state === 'bonus'));
check('bonus aria labels name the bot', model.sections[9].bonus[0].aria.includes('Анна') && model.sections[9].bonus[1].aria.includes('Александр'));
check('no node is current after the course', allNodes(model).every((n) => !n.current));
check('every segment is filled after the course', model.sections.every((s) => s.segments.every((seg) => seg.state === 'done')));
check('no bonus outside the mastery chapter', model.sections.slice(0, 9).every((s) => s.bonus.length === 0));

// ---- piece icons for the path ----
check('piece mapping follows the lesson title', LP.pieceForLesson({ title: 'Пешка', icon: 'pawn' }) === 'p' &&
  LP.pieceForLesson({ title: 'Король в эндшпиле', icon: 'crown' }) === 'k' &&
  LP.pieceForLesson({ title: 'Два слона и пространство', icon: 'board' }) === 'b');
check('piece mapping falls back to the lesson icon', LP.pieceForLesson({ title: 'Вилка', icon: 'target' }) === 'n');
check('all six chess pieces are used', new Set(lessons.map(LP.pieceForLesson)).size === 6);
check('every lesson node carries a piece', allNodes(model).filter((n) => n.kind === 'lesson').every((n) => /^[pnbrqk]$/.test(n.piece)));

console.log(`\n${ok} passed, ${fail} failed`);
if (fail) process.exit(1);
