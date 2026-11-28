const path = require('path');

global.window = global;
global.document = {
  addEventListener: () => {},
  readyState: 'loading'
};
let storage = {};
global.localStorage = {
  getItem: (key) => (Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null),
  setItem: (key, value) => { storage[key] = String(value); }
};
global.GambitUI = { escapeHtml: (s) => String(s) };
const BOTS = [
  { id: 'sofia', name: 'София', rating: 1200, country: 'BR', tier: 'intermediate' },
  { id: 'tim', name: 'Тим', rating: 600, country: 'US', tier: 'beginner' },
  { id: 'processor', name: 'Движок', rating: 1200, country: null, tier: 'special', isProcessor: true }
];
global.GambitData = {
  BOTS,
  AVATARS: [],
  TIME_CONTROLS: [],
  COUNTRIES: [],
  PUZZLES: [],
  LESSONS: [],
  normalizeCpuRating(value) {
    const n = Number(value);
    const safe = Number.isFinite(n) ? n : 1200;
    return Math.max(100, Math.min(3000, Math.round(safe / 100) * 100));
  },
  getBot(key, rating) {
    let bot = BOTS.find((b) => b.id === key);
    if (!bot && typeof key === 'number') bot = BOTS.find((b) => !b.isProcessor && b.rating === key);
    if (!bot) bot = BOTS[0];
    if (bot.isProcessor) return Object.assign({}, bot, { rating: Number(rating) || 1200 });
    return bot;
  },
  getTimeControl() { return { id: '5+0', label: '5 мин', sub: 'Блиц', minutes: 5, inc: 0 }; }
};
global.ChessEngine = {};
global.GambitBoard = {};
global.GambitSound = { enabled: false };

require(path.join(__dirname, '../app/src/main/assets/www/js/app.js'));
const App = global.App;

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra || ''); }
}

function makeStats(overrides) {
  const st = Object.assign({
    rating: 1200, games: 0, wins: 0, draws: 0, losses: 0, history: [],
    puzzleRating: 1000, puzzlesSolved: 0, puzzleAttempts: 0, streak: 0, bestStreak: 0,
    lastSolve: null, lessons: {}, puzzleDone: {}, totalMoveTime: 0
  }, overrides || {});
  st.ratingSnapshot = App.captureRatingSnapshot(st);
  if (st.ratingArchiveComplete == null) st.ratingArchiveComplete = true;
  return st;
}

function setState(stats, games) {
  App.state = {
    version: 2,
    profile: { name: 'Игрок', avatar: 0, country: 'RU', joined: 1 },
    settings: {
      sound: true, haptics: true, coords: true, showLegal: true,
      theme: 'green', animate: true, confetti: true, reviewPreset: 'balanced'
    },
    stats,
    prefs: { botId: 'sofia', botRating: 1200, processorRating: 1200, timeControl: '5+0', color: 'random' },
    crowns: {},
    games: games || [],
    savedGame: null,
    daily: { key: null, done: false },
    lastPgn: '',
    lastGame: null
  };
  App.ui.tab = 'more';
  App.ui.screens = [];
  App.ui.layers = [];
}

function makeGame(overrides) {
  return Object.assign({
    id: 'g1',
    mode: 'bot',
    status: 'finished',
    result: '1-0',
    playerColor: 'w',
    botId: 'sofia',
    botRating: 1200,
    botName: 'София',
    moves: ['e4', 'e5'],
    startedAt: 1,
    updatedAt: 2,
    finishedAt: 2,
    oldRating: 1200,
    ratingDelta: 12
  }, overrides || {});
}

// A rating without a complete archive must survive an attempted rebuild.
setState(makeStats({ rating: 1500 }), []);
let result = App.rebuildStatsFromGames();
check('empty incomplete archive keeps rating',
  result.skipped === true && App.state.stats.rating === 1500,
  JSON.stringify(result));
check('empty incomplete archive keeps counts',
  App.state.stats.games === 0 && App.state.stats.wins === 0 &&
  App.state.stats.draws === 0 && App.state.stats.losses === 0);

// Loading an old save creates a snapshot and marks archive completeness unknown.
storage[App.KEY] = JSON.stringify({
  version: 2,
  stats: { rating: 1500, games: 0, wins: 0, draws: 0, losses: 0, history: [] },
  games: []
});
const loaded = App.loadState();
check('old save gets a rating snapshot',
  loaded.stats.ratingSnapshot && loaded.stats.ratingSnapshot.rating === 1500,
  loaded.stats.ratingSnapshot);
check('old save archive is marked incomplete', loaded.stats.ratingArchiveComplete === false);
App.state = loaded;
App.ui.tab = 'more';
App.ui.screens = [];
result = App.rebuildStatsFromGames();
check('old save rating is not rebuilt from empty archive',
  result.skipped === true && App.state.stats.rating === 1500);

storage[App.KEY] = JSON.stringify({
  version: 2,
  stats: {
    rating: 1500, games: 0, wins: 0, draws: 0, losses: 0, history: [],
    ratingSnapshot: { rating: 1500, games: 0, wins: 0, draws: 0, losses: 0, history: [] }
  },
  games: []
});
const snapshotOnly = App.loadState();
check('snapshot without completeness flag is treated as incomplete',
  snapshotOnly.stats.ratingArchiveComplete === false);

// A complete archive may be rebuilt, but game history fields stay untouched.
const completeGame = makeGame({ id: 'g1', oldRating: 999, ratingDelta: 999, finishedAt: 10 });
const completeStats = makeStats({
  rating: 1212, games: 1, wins: 1,
  history: [{ gameId: 'g1', t: 10, rating: 1212, delta: 12, res: 'win', opp: 'София', oppRating: 1200 }]
});
setState(completeStats, [completeGame]);
result = App.rebuildStatsFromGames();
check('complete archive rebuilds rating',
  result.rating === 1212 && App.state.stats.games === 1 && App.state.stats.wins === 1,
  JSON.stringify(result));
check('complete archive rebuild keeps game rating fields',
  completeGame.oldRating === 999 && completeGame.ratingDelta === 999);
check('complete archive rebuild keeps game ids in history',
  App.state.stats.history[0] && App.state.stats.history[0].gameId === 'g1');

// Deleting a local game must not touch the rating.
const localGame = makeGame({
  id: 'local-1', mode: 'local', botId: null, botRating: null,
  botName: null, oldRating: null, ratingDelta: null
});
const localStats = makeStats({ rating: 1500 });
setState(localStats, [localGame]);
App.deleteGame('local-1');
check('deleting a local game keeps rating', App.state.stats.rating === 1500);
check('deleting a local game keeps counts',
  App.state.stats.games === 0 && App.state.games.length === 0);

// Deleting a friendly branch must not touch the rating.
const branchGame = makeGame({ id: 'branch-1', unrated: true, oldRating: 1480, ratingDelta: 20 });
const branchStats = makeStats({ rating: 1500 });
setState(branchStats, [branchGame]);
App.deleteGame('branch-1');
check('deleting a branch keeps rating', App.state.stats.rating === 1500);
check('deleting a branch keeps counts', App.state.stats.games === 0);

// Deleting a rated game removes only its recorded contribution.
const ratedGame = makeGame({ id: 'rated-1', finishedAt: 50, oldRating: 1480, ratingDelta: 20 });
const ratedStats = makeStats({
  rating: 1500, games: 1, wins: 1,
  history: [{ gameId: 'rated-1', t: 50, rating: 1500, delta: 20, res: 'win', opp: 'София', oppRating: 1200 }]
});
setState(ratedStats, [ratedGame]);
App.deleteGame('rated-1');
check('deleting a rated game subtracts its delta', App.state.stats.rating === 1480);
check('deleting a rated game removes its counts',
  App.state.stats.games === 0 && App.state.stats.wins === 0);
check('deleting a rated game removes its history',
  App.state.stats.history.length === 0);
check('deleting a rated game updates the snapshot',
  App.state.stats.ratingSnapshot.rating === 1480 &&
  App.state.stats.ratingSnapshot.games === 0);

// Legacy history entries without gameId still match by result and rating.
const legacyGame = makeGame({ id: 'legacy-1', finishedAt: 100, oldRating: 1200, ratingDelta: 12 });
const legacyStats = makeStats({
  rating: 1212, games: 1, wins: 1,
  history: [{ t: 100, rating: 1212, delta: 12, res: 'win', opp: 'София', oppRating: 1200 }]
});
setState(legacyStats, [legacyGame]);
App.deleteGame('legacy-1');
check('legacy history entry is removed', App.state.stats.history.length === 0);
check('legacy rated game is subtracted', App.state.stats.rating === 1200);

// A rated legacy record without a delta keeps the current rating and marks
// the archive as incomplete instead of guessing a replacement rating.
const unknownGame = makeGame({ id: 'unknown-1', oldRating: 1480, ratingDelta: null });
const unknownStats = makeStats({
  rating: 1500, games: 1, wins: 1,
  history: [{ t: 2, rating: 1500, delta: 20, res: 'win', opp: 'София', oppRating: 1200 }]
});
setState(unknownStats, [unknownGame]);
App.deleteGame('unknown-1');
check('missing delta keeps the current rating', App.state.stats.rating === 1500);
check('missing delta marks archive incomplete', App.state.stats.ratingArchiveComplete === false);

// Saving mirrors the current rating into the independent snapshot.
const saveStats = makeStats({
  rating: 1400,
  history: [{ t: 5, rating: 1400, delta: 10, res: 'win', opp: 'София', oppRating: 1200 }]
});
setState(saveStats, []);
App.save();
check('save syncs the rating snapshot',
  App.state.stats.ratingSnapshot.rating === 1400 &&
  App.state.stats.ratingSnapshot.history.length === 1);

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
