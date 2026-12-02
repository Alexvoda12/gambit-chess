/* Small, dependency-free URL map for the Gambit web build.
 *
 * The APK runs from file://, where History API paths are not useful. app.js
 * only applies these routes when the page is served over http(s); the native
 * build keeps its relative asset paths and its existing back behaviour.
 */
(function (global) {
  'use strict';

  var TABS = {
    home: '/home',
    puzzles: '/tasks',
    lessons: '/lessons',
    more: '/more'
  };

  var TAB_BY_PATH = {
    '/home': 'home',
    '/tasks': 'puzzles',
    '/lessons': 'lessons',
    '/more': 'more'
  };

  function normalize(path) {
    var p = String(path || '/');
    var cut = p.search(/[?#]/);
    if (cut >= 0) p = p.slice(0, cut);
    if (!p) p = '/';
    if (p.charAt(0) !== '/') p = '/' + p;
    p = p.replace(/\/{2,}/g, '/');
    if (p.length > 1) p = p.replace(/\/+$/, '');
    return p || '/';
  }

  function decodePart(part) {
    try { return decodeURIComponent(part); } catch (e) { return part; }
  }

  function parse(path) {
    var p = normalize(path);
    if (p === '/' || p === '/home') return { tab: 'home', root: p === '/' };
    if (TAB_BY_PATH[p]) return { tab: TAB_BY_PATH[p] };

    var match = p.match(/^\/lessons\/([^/]+)$/);
    if (match) return { tab: 'lessons', lesson: decodePart(match[1]) };

    match = p.match(/^\/tasks\/([^/]+)$/);
    if (match) {
      var task = decodePart(match[1]);
      return task === 'daily'
        ? { tab: 'puzzles', daily: true }
        : { tab: 'puzzles', category: task };
    }

    match = p.match(/^\/game\/([^/]+)$/);
    if (match) return { tab: 'home', game: decodePart(match[1]) };

    return { tab: 'home', unknown: true };
  }

  function tabPath(tab) {
    return TABS[tab] || TABS.home;
  }

  function lessonPath(id) {
    return '/lessons/' + encodeURIComponent(String(id));
  }

  function taskPath(category) {
    return '/tasks/' + encodeURIComponent(String(category));
  }

  function gamePath(id) {
    return '/game/' + encodeURIComponent(String(id));
  }

  global.GambitRoutes = {
    TABS: TABS,
    normalize: normalize,
    parse: parse,
    tabPath: tabPath,
    lessonPath: lessonPath,
    taskPath: taskPath,
    gamePath: gamePath
  };
})(typeof window !== 'undefined' ? window : globalThis);
