const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
let ok = 0;
let fail = 0;
function check(name, condition, extra) {
  if (condition) { ok += 1; console.log('OK  ', name); }
  else { fail += 1; console.log('FAIL', name, extra === undefined ? '' : extra); }
}

const phone = read('app/src/main/assets/www/js/sync.js');
const watch = read('wear/src/main/java/com/gambit/chess/wear/WearSyncClient.java');
const settings = read('wear/src/main/java/com/gambit/chess/wear/WatchSettings.java');
const controller = read('wear/src/main/java/com/gambit/chess/wear/GameController.java');

check('phone and watch share the same data layer paths',
  phone.includes('wearSyncPush') && watch.includes('/gambit/watch_state')
  && watch.includes('/gambit/phone_state'));
check('watch only publishes settings changed by the player',
  settings.includes('KEY_DIRTY') && settings.includes('markDirty(')
  && settings.includes('clearDirty()') && watch.includes('settings.clearDirty()'));
check('watch remotes do not mark settings dirty', settings.includes('if (applyingRemote) return;'));
check('phone applies only dirty watch settings',
  phone.includes('new Set(Array.isArray(watch.dirty)') && phone.includes('wants('));
check('watch imports unfinished phone games',
  controller.includes('boolean importFromPhone(JSONObject state)')
  && controller.includes('"open".equals(candidate.optString("status", "open"))'));
check('watch records its game for sync', controller.includes('JSONObject toSyncJson()')
  && controller.includes('out.put("moves", moves)'));

function boot() {
  let saved = 0;
  let pushed = '';
  const App = {
    version: 'test',
    ui: { booted: true },
    state: {
      prefs: { botId: 'sofia', botRating: 1200, processorRating: 1200, color: 'w', timeControl: '10+0' },
      settings: { haptics: true, coords: false, showLegal: true, appTheme: 'warm', pieceSet: 'minimal' },
      profile: { name: 'Игрок' },
      stats: { rating: 1200, games: 0, wins: 0, draws: 0, losses: 0, history: [] },
      games: []
    },
    D: { BOTS: [
      { id: 'tim', name: 'Тим', rating: 600, country: 'US', avatar: 0 },
      { id: 'processor', name: 'Движок', rating: 1200, isProcessor: true }
    ] },
    save() { saved += 1; return true; },
    toast() {},
    applyAppTheme() {},
    refreshOpenBoards() {},
    syncRatingSnapshot() {},
    findGame(id) { return this.state.games.find((g) => g.id === id) || null; },
    saveGameRecord(record) {
      const i = this.state.games.findIndex((g) => g.id === record.id);
      if (i >= 0) this.state.games[i] = Object.assign(this.state.games[i], record);
      else this.state.games.unshift(record);
      this.save();
    },
    init() {}
  };
  const window = { App, document: { querySelectorAll() { return []; } }, setTimeout, clearTimeout, console };
  window.window = window;
  window.GambitNative = {
    wearSyncStart() {},
    wearSyncPush(json) { pushed = json; },
    wearSyncNow() {},
    wearSyncStatus() { return 'connected'; }
  };
  vm.runInNewContext(phone, window, { filename: 'sync.js' });
  window.GambitSync.start();
  return { App, window, pushed: () => pushed };
}

const first = boot();
check('phone starts the Data Layer bridge', first.pushed().length > 0);
first.window.GambitSync.applyWatch(JSON.stringify({
  settings: { botId: 'tim', color: 'b', haptics: false, dirty: ['botId', 'color', 'haptics'] },
  game: { id: 'watch-1', moves: ['e2e4', 'e7e5', 'g1f3'], status: 'open', playerColor: 'w', botId: 'tim', botRating: 600, updatedAt: 100 }
}));
check('dirty watch settings overwrite the phone', first.App.state.prefs.botId === 'tim'
  && first.App.state.prefs.color === 'b' && first.App.state.settings.haptics === false);
check('watch game appears in the phone archive', first.App.state.games.length === 1
  && first.App.state.games[0].moves.length === 3);
const before = first.App.state.prefs.botId;
first.window.GambitSync.applyWatch(JSON.stringify({ settings: { botId: 'processor', dirty: [] } }));
check('clean watch settings do not overwrite the phone', first.App.state.prefs.botId === before);
first.window.GambitSync.applyWatch(JSON.stringify({
  game: { id: 'watch-1', moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], status: 'finished', result: '1-0', playerColor: 'w', botId: 'tim', botRating: 600, updatedAt: 200 }
}));
check('finished watch game updates the archive', first.App.state.games[0].status === 'finished'
  && first.App.state.games[0].ratingMerged === true);
check('finished watch game affects the phone rating', first.App.state.stats.rating > 1200
  && first.App.state.stats.games === 1);
const rating = first.App.state.stats.rating;
first.window.GambitSync.applyWatch(JSON.stringify({
  game: { id: 'watch-1', moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], status: 'finished', result: '1-0', playerColor: 'w', botId: 'tim', botRating: 600, updatedAt: 300 }
}));
check('the same finished game is not counted twice', first.App.state.stats.rating === rating
  && first.App.state.stats.games === 1);

const second = boot();
second.App.state.games.push({
  id: 'phone-1', moves: ['e2e4', 'e7e5'], status: 'finished', result: '1-0',
  playerColor: 'w', botId: 'tim', botRating: 600, oldRating: 1200,
  ratingDelta: 5, ratingMerged: false
});
second.window.GambitSync.applyWatch(JSON.stringify({
  game: { id: 'phone-1', moves: ['e2e4', 'e7e5'], status: 'finished', result: '1-0',
    playerColor: 'w', botId: 'tim', botRating: 600, updatedAt: 400 }
}));
check('a phone-rated game is not rated again from the watch',
  second.App.state.stats.rating === 1200 && second.App.state.stats.games === 0);

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
