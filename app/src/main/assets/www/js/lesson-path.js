/* Gambit Chess — lesson path model: chapter sections, node states and trail geometry. */
(function (global) {
  'use strict';

  // The path is laid out in a 340-unit design space. The renderer keeps the
  // vertical coordinates in pixels and stretches only the horizontal axis, so
  // the trail and the nodes stay aligned at every screen width.
  const DESIGN_WIDTH = 340;
  const LANE_X = [170, 278, 62]; // centre, right, left
  const LANE_PATTERN = [0, 1, 0, 2, 0, 1, 0, 2];
  const GAP = 96;
  const TOP = 76;
  const BOTTOM = 58;
  const TONES = ['green', 'blue', 'purple', 'gold', 'teal', 'red', 'orange'];

  function laneAt(index) {
    const n = LANE_PATTERN.length;
    return LANE_PATTERN[((index % n) + n) % n];
  }

  function toneAt(index) {
    const n = TONES.length;
    return TONES[((index % n) + n) % n];
  }

  function trailBetween(a, b) {
    const mid = (b.y - a.y) / 2;
    return `M ${a.x} ${a.y} C ${a.x} ${a.y + mid}, ${b.x} ${b.y - mid}, ${b.x} ${b.y}`;
  }

  // Course-map illustrations use the classic set even when the board uses
  // minimal pieces: the map is artwork, not a playable board.
  const PIECE_BY_ICON = {
    pawn: 'p', board: 'k', grid: 'r', target: 'n', bolt: 'n', crown: 'q',
    flag: 'r', eye: 'b', star: 'q', chart: 'r', book: 'b', handshake: 'p',
    binocular: 'q', trophy: 'k'
  };

  function pieceForLesson(lesson) {
    if (!lesson) return 'p';
    const title = String(lesson.title || '').toLowerCase();
    if (title.includes('ферз')) return 'q';
    if (title.includes('ладь')) return 'r';
    if (title.includes('слон')) return 'b';
    if (title.includes('кон')) return 'n';
    if (title.includes('пешк')) return 'p';
    if (title.includes('корол')) return 'k';
    return PIECE_BY_ICON[lesson.icon] || 'p';
  }

  function lessonAria(lesson, index, state) {
    const tail = state === 'done' ? 'Пройден. Повторить'
      : state === 'current' ? 'Сейчас. Начать'
        : state === 'locked' ? 'Закрыт' : 'Открыть';
    return `Урок ${index}. ${lesson.title}. ${tail}`;
  }

  function gateAria(chapter, index, state) {
    const gate = chapter.gate;
    const tail = state === 'passed' ? 'Сдан. Пересдать'
      : state === 'current' || state === 'ready' ? `Бот ${gate.name}, рейтинг ${gate.rating}. Начать`
        : 'Закрыт';
    return `Экзамен главы ${index + 1}. ${chapter.title}. ${tail}`;
  }

  function build(opts) {
    const o = opts || {};
    const chapters = Array.isArray(o.chapters) ? o.chapters : [];
    const getLessons = typeof o.getLessons === 'function' ? o.getLessons : function () { return []; };
    const isLessonDone = typeof o.isLessonDone === 'function' ? o.isLessonDone : function () { return false; };
    const isLessonUnlocked = typeof o.isLessonUnlocked === 'function' ? o.isLessonUnlocked : function () { return true; };
    const isChapterUnlocked = typeof o.isChapterUnlocked === 'function' ? o.isChapterUnlocked : function () { return true; };
    const gatePassed = typeof o.gatePassed === 'function' ? o.gatePassed : function () { return false; };
    const bonusByChapter = o.bonusByChapter && typeof o.bonusByChapter === 'object' ? o.bonusByChapter : {};
    const target = o.target && typeof o.target === 'object' ? o.target : { type: 'complete' };
    const targetLessonId = target.type === 'lesson' && target.lesson ? target.lesson.id : null;
    const targetChapterId = target.chapter && target.chapter.id ? target.chapter.id : null;
    const targetGate = target.type === 'gate' && targetChapterId ? targetChapterId : null;

    let total = 0;
    let done = 0;
    let gatesTotal = 0;
    let gatesPassed = 0;
    let targetNode = null;

    const sections = chapters.map(function (chapter, chapterIndex) {
      const lessons = getLessons(chapter.id) || [];
      const unlocked = !!isChapterUnlocked(chapter.id);
      const lessonsDone = lessons.filter(function (lesson) { return isLessonDone(lesson.id); }).length;
      const allDone = lessons.length > 0 && lessonsDone >= lessons.length;
      const passed = !chapter.gate || !!gatePassed(chapter.id);
      const complete = unlocked && allDone && passed;
      const active = !!(targetChapterId && targetChapterId === chapter.id && target.type !== 'complete');
      const nodes = [];

      total += lessons.length;
      done += lessonsDone;
      if (chapter.gate) {
        gatesTotal++;
        if (passed) gatesPassed++;
      }

      lessons.forEach(function (lesson, lessonIndex) {
        const finished = isLessonDone(lesson.id);
        const current = targetLessonId === lesson.id;
        const state = finished ? 'done' : current ? 'current' : (isLessonUnlocked(lesson.id) ? 'open' : 'locked');
        const lane = laneAt(nodes.length);
        nodes.push({
          kind: 'lesson',
          id: lesson.id,
          chapterId: chapter.id,
          title: lesson.title,
          icon: lesson.icon || 'book',
          piece: pieceForLesson(lesson),
          minutes: lesson.minutes || 0,
          goal: lesson.goal || '',
          number: lessonIndex + 1,
          state: state,
          current: current,
          lane: lane,
          x: LANE_X[lane],
          y: TOP + nodes.length * GAP,
          aria: lessonAria(lesson, lessonIndex + 1, state)
        });
        if (current) targetNode = { sectionIndex: chapterIndex, nodeIndex: nodes.length - 1, kind: 'lesson' };
      });

      if (chapter.gate) {
        const current = targetGate === chapter.id;
        const ready = unlocked && allDone && !passed;
        const state = passed ? 'passed' : current ? 'current' : ready ? 'ready' : 'locked';
        const lane = 0;
        nodes.push({
          kind: 'gate',
          chapterId: chapter.id,
          botId: chapter.gate.botId,
          name: chapter.gate.name,
          rating: chapter.gate.rating,
          timeId: chapter.gate.timeId || '',
          state: state,
          current: current,
          lane: lane,
          x: LANE_X[lane],
          y: TOP + nodes.length * GAP,
          aria: gateAria(chapter, chapterIndex, state)
        });
        if (current) targetNode = { sectionIndex: chapterIndex, nodeIndex: nodes.length - 1, kind: 'gate' };
      }

      const segments = nodes.slice(0, -1).map(function (node, i) {
        const next = nodes[i + 1];
        const finished = node.state === 'done' || node.state === 'passed';
        return { d: trailBetween(node, next), state: finished ? 'done' : 'todo' };
      });

      const bonus = [];
      const bonusList = unlocked && passed ? (bonusByChapter[chapter.id] || []) : [];
      bonusList.forEach(function (item, i) {
        bonus.push({
          kind: 'bonus',
          bot: item.bot,
          name: item.name,
          rating: item.rating,
          title: item.title || item.name,
          state: 'bonus',
          lane: i % 2 ? 2 : 0,
          aria: `Бонусное испытание. ${item.name}, рейтинг ${item.rating}. Начать`
        });
      });

      return {
        id: chapter.id,
        index: chapterIndex,
        title: chapter.title,
        short: chapter.short || chapter.title,
        level: chapter.level || '',
        subtitle: chapter.subtitle || '',
        icon: chapter.icon || 'book',
        tone: toneAt(chapterIndex),
        unlocked: unlocked,
        active: active,
        complete: complete,
        allDone: allDone,
        lessonsDone: lessonsDone,
        lessonsTotal: lessons.length,
        pct: lessons.length ? Math.round(lessonsDone / lessons.length * 100) : 0,
        gate: chapter.gate || null,
        gatePassed: passed,
        nodes: nodes,
        segments: segments,
        bonus: bonus,
        height: TOP + Math.max(0, nodes.length - 1) * GAP + BOTTOM
      };
    });

    return {
      designWidth: DESIGN_WIDTH,
      gap: GAP,
      total: total,
      done: done,
      pct: total ? Math.round(done / total * 100) : 0,
      gatesTotal: gatesTotal,
      gatesPassed: gatesPassed,
      sections: sections,
      targetNode: targetNode,
      complete: target.type === 'complete' && total > 0 && done >= total
    };
  }

  global.GambitLessonPath = {
    DESIGN_WIDTH: DESIGN_WIDTH,
    LANE_X: LANE_X,
    GAP: GAP,
    TOP: TOP,
    BOTTOM: BOTTOM,
    laneAt: laneAt,
    toneAt: toneAt,
    trailBetween: trailBetween,
    pieceForLesson: pieceForLesson,
    build: build
  };
})(window);
