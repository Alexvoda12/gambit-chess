/* Regression tests for the web URL map used by tabs, lessons, tasks and games. */
const path = require('path');

const www = path.join(__dirname, '../app/src/main/assets/www');
require(path.join(www, 'js/routes.js'));
const R = globalThis.GambitRoutes;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}

check('home maps to /home', R.tabPath('home') === '/home');
check('tasks tab maps to /tasks', R.tabPath('puzzles') === '/tasks');
check('lessons tab maps to /lessons', R.tabPath('lessons') === '/lessons');
check('more tab maps to /more', R.tabPath('more') === '/more');
check('unknown tab falls back home', R.tabPath('nope') === '/home');

check('/home opens home', R.parse('/home').tab === 'home');
check('/tasks opens tasks', R.parse('/tasks').tab === 'puzzles');
check('/lessons opens lessons', R.parse('/lessons').tab === 'lessons');
check('/more opens more', R.parse('/more').tab === 'more');
check('root opens home and is marked for canonicalisation', R.parse('/').tab === 'home' && R.parse('/').root === true);

check('trailing slash normalises', R.parse('/lessons/').tab === 'lessons');
check('query string is ignored', R.parse('/tasks?from=home').tab === 'puzzles');
check('lesson deep link keeps its id', R.parse('/lessons/pawn-1').lesson === 'pawn-1');
check('encoded lesson id is decoded', R.parse('/lessons/pawn%2D1').lesson === 'pawn-1');
check('task category deep link keeps its id', R.parse('/tasks/mate-in-1').category === 'mate-in-1');
check('daily puzzle has its own route', R.parse('/tasks/daily').daily === true);
check('game deep link keeps its id', R.parse('/game/abc123').game === 'abc123');
check('unknown path falls back home', R.parse('/nope').tab === 'home' && R.parse('/nope').unknown === true);

check('lessonPath encodes the id', R.lessonPath('a b') === '/lessons/a%20b');
check('taskPath encodes the id', R.taskPath('mate in 1') === '/tasks/mate%20in%201');
check('gamePath encodes the id', R.gamePath('a/b') === '/game/a%2Fb');
check('duplicate slashes collapse', R.normalize('//lessons///pawn-1') === '/lessons/pawn-1');

console.log(`\n${ok} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
