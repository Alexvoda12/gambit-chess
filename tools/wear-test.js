const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const wear = path.join(root, 'wear');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));
const size = (file) => (exists(file) ? fs.statSync(path.join(root, file)).size : 0);

let ok = 0;
let fail = 0;
function check(name, condition, extra) {
  if (condition) {
    ok += 1;
    console.log('OK  ', name);
  } else {
    fail += 1;
    console.log('FAIL', name, extra === undefined ? '' : extra);
  }
}

const gradle = read('wear/build.gradle');
const phoneGradle = read('app/build.gradle');
const syncBridge = read('app/src/main/java/com/gambit/chess/WearSync.java');
const watchSync = read('wear/src/main/java/com/gambit/chess/wear/WearSyncClient.java');
const phoneSync = read('app/src/main/assets/www/js/sync.js');
const phoneApp = read('app/src/main/assets/www/js/app.js');
const manifest = read('wear/src/main/AndroidManifest.xml');
const view = read('wear/src/main/java/com/gambit/chess/wear/ChessView.java');
const controller = read('wear/src/main/java/com/gambit/chess/wear/GameController.java');
const activity = read('wear/src/main/java/com/gambit/chess/wear/MainActivity.java');
const engine = read('wear/src/main/java/com/gambit/chess/wear/StockfishEngine.java');
const settings = read('wear/src/main/java/com/gambit/chess/wear/WatchSettings.java');
const readme = read('wear/README.md');

const versionName = (gradle.match(/versionName\s+'([^']+)'/) || [])[1];
const versionCode = (gradle.match(/versionCode\s+(\d+)/) || [])[1];

check('wear module is included', read('settings.gradle').includes("include ':wear'"));
check('wear package is com.gambit.chess', gradle.includes("applicationId 'com.gambit.chess'"));
check('phone and watch share the Data Layer package', phoneGradle.includes("applicationId 'com.gambit.chess'") && gradle.includes("applicationId 'com.gambit.chess'"));
check('wear version is 1.3.31', versionName === '1.3.31', versionName);
check('wear versionCode is 76', versionCode === '76', versionCode);
check('phone and watch use Google Play services Wearable', phoneGradle.includes('play-services-wearable') && gradle.includes('play-services-wearable'));
check('phone publishes a gzipped full-state asset', syncBridge.includes('PHONE_PATH') && syncBridge.includes('GZIPOutputStream') && syncBridge.includes('Asset.createFromBytes'));
check('watch publishes its game and settings as a data item', watchSync.includes('WATCH_PATH') && watchSync.includes('settings.toJson()') && watchSync.includes('game.toSyncJson()'));
check('watch receives the phone asset and imports the game', watchSync.includes('GZIPInputStream') && watchSync.includes('importFromPhone'));
check('watch exposes sync status and manual refresh', view.includes('"Синхронизация"') && view.includes('setSyncAction') && view.includes('setSyncStatus'));
check('phone settings expose wear sync status', phoneApp.includes('Синхронизация с часами') && phoneApp.includes('data-wear-sync-status') && phoneApp.includes('wear-sync'));
check('phone mirrors saves and merges watch games', phoneSync.includes('wearSyncPush') && phoneSync.includes('applyWatch') && phoneSync.includes('ratingForWatchGame'));
check('wear minSdk is 30', /minSdk\s+30/.test(gradle));
check('wear target/compile SDK is 34', /targetSdk\s+34/.test(gradle) && /compileSdk\s+34/.test(gradle));
check('wear builds only watch ABIs', /abiFilters\s+'armeabi-v7a',\s*'x86_64'/.test(gradle));
check('release uses the existing Gambit signer', gradle.includes('signingConfig signingConfigs.release')
  && gradle.includes("rootProject.file(keystoreProperties['storeFile']"));

check('manifest requires watch hardware', /android.hardware.type.watch[\s\S]*?android:required="true"/.test(manifest));
check('manifest is standalone', manifest.includes('com.google.android.wearable.standalone')
  && manifest.includes('android:value="true"'));
check('manifest declares vibration', manifest.includes('android.permission.VIBRATE'));
check('manifest has a launcher activity', manifest.includes('android.intent.category.LAUNCHER'));
check('manifest declares the wearable shared library', manifest.includes('com.google.android.wearable')
  && manifest.includes('android:required="false"'));

check('armeabi-v7a Stockfish binary is present', size('wear/src/main/jniLibs/armeabi-v7a/libstockfish.so') > 1_000_000,
  size('wear/src/main/jniLibs/armeabi-v7a/libstockfish.so'));
check('x86_64 Stockfish binary is present for the emulator', size('wear/src/main/jniLibs/x86_64/libstockfish.so') > 1_000_000,
  size('wear/src/main/jniLibs/x86_64/libstockfish.so'));
check('vendored chesslib is present', size('wear/libs/chesslib-1.3.7.jar') > 100_000);
check('vendored commons-lang3 is present', size('wear/libs/commons-lang3-3.18.0.jar') > 100_000);
check('engine is the native Stockfish wrapper', engine.includes('final class StockfishEngine')
  && engine.includes('ProcessBuilder') && engine.includes('private final File binary'));

for (const style of ['night', 'classic', 'day']) {
  const files = fs.readdirSync(path.join(wear, `src/main/assets/pieces/${style}`));
  check(`all 12 ${style} piece bitmaps are bundled`,
    files.filter((file) => file.endsWith('.png')).length === 12, files.length);
}

check('watch has a persisted settings store', settings.includes('final class WatchSettings')
  && settings.includes('SharedPreferences') && settings.includes('setTheme')
  && settings.includes('setPieceStyle') && settings.includes('setHaptics')
  && settings.includes('resetLook'));
check('watch ships three interface themes', settings.includes('GAMBIT("Gambit"')
  && settings.includes('MIDNIGHT("Ночь"') && settings.includes('CLASSIC("Классика"'));
check('watch ships three piece styles', settings.includes('NIGHT("Ночь", "night")')
  && settings.includes('CLASSIC("Классика", "classic"') && settings.includes('DAY("День", "day"'));

check('home screen is a real app shell', view.includes('private void drawHome(')
  && view.includes('drawHomeLogo') && view.includes('drawBotCard')
  && view.includes('drawColorPills') && view.includes('drawPrimaryButton')
  && view.includes('drawSecondaryButtons'));
check('home offers play, bots and settings', view.includes('"Играть"')
  && view.includes('"Продолжить"') && view.includes('"Боты"')
  && view.includes('"Настройки"') && view.includes('openBots(Screen.HOME)')
  && view.includes('openSettings(Screen.HOME)'));
check('home resumes an unfinished game', view.includes('gameStarted && !game.isGameOver()')
  && view.includes('screen = Screen.GAME') && view.includes('startNewGame'));
check('home hides colour choice while a game is active', view.includes('Партия:')
  && view.includes('drawColorPills(canvas, unit * 0.515f'));

check('bot selection is a dedicated screen', view.includes('private void drawBots(')
  && view.includes('drawBotAvatar') && view.includes('game.setBot(bot)')
  && view.includes('"Выбери соперника"') && view.includes('drawBotList'));
check('bots are one scrollable list with the engine first',
  view.includes('drawEngineRow(canvas') && view.includes('botsScroll')
  && view.includes('MotionEvent.ACTION_MOVE')
  && !view.includes('drawBotTabs') && !view.includes('drawBotGrid'));
check('engine rating uses a draggable slider', view.includes('engineSliderTrack')
  && view.includes('engineSliderHit') && view.includes('setEngineSliderFromX')
  && view.includes('game.setProcessorRating(rating)')
  && !view.includes('drawRoundButton'));
for (const name of ['Тим', 'Мэри', 'Марк', 'Борис', 'София', 'Аиша', 'Елена',
  'Дэниел', 'Рафаэль', 'Анна', 'Зоя', 'Оскар', 'Мия', 'Клара', 'Джей',
  'Александр', 'Движок', 'Миттенс']) {
  check(`bot roster contains ${name}`, controller.includes(`"${name}"`));
}
check('Mittens stays at 300 for 20 moves then snaps to 2800 Patricia',
  controller.includes('isMittensPatricia() ? 2800 : 300')
    && controller.includes('botMovesMade() >= 20')
    && controller.includes('return isMittensPatricia() ? 1.0 : 0.0;'));
check('Mittens weak phase blunders heavily and searches shallow',
  controller.includes('!isMittensPatricia() && Math.random() < 0.55')
    && controller.includes('if (bot.isMittens() && !isMittensPatricia()) return 1;')
    && controller.includes('if (bot.isMittens() && !isMittensPatricia()) return 80;'));
check('Patricia mode switches Mittens kitten eyes to red',
  view.includes('loadAvatarBitmap(17, "mittens-red.png")')
    && view.includes('game.isMittensPatricia() ? 17 : bot.avatar'));
check('Mittens requests MultiPV candidates for the Patricia selector',
  controller.includes('bot.isMittens() ? 5 : 1') && controller.includes('chooseMittensMove('));
check('bot profiles carry strength and search settings', controller.includes('enum Bot {')
  && controller.includes('bot.depth') && controller.includes('bot.movetime')
  && controller.includes('String subtitle()') && controller.includes('processorRating')
  && controller.includes('activeDepth()') && controller.includes('activeMovetime()')
  && controller.includes('activeSkill()') && controller.includes('shouldBlunder()'));
check('native Stockfish applies Skill Level for bots', engine.includes('Skill Level')
  && engine.includes('int skill') && controller.includes('activeSkill(),'));
check('bot portraits match the phone roster plus the Mittens kitten pair', (() => {
  const files = fs.readdirSync(path.join(wear, 'src/main/assets/avatars')).filter((file) => file.endsWith('.png'));
  return files.length === 18 && files.includes('mittens.png') && files.includes('mittens-red.png');
})(), fs.readdirSync(path.join(wear, 'src/main/assets/avatars')));
check('Mittens uses avatar slot 16 and the watch loads both kitten bitmaps',
  controller.includes('MITTENS("mittens", "Миттенс"') && controller.includes(', 16, 3, 1, 80)')
    && view.includes('loadAvatarBitmap(16, "mittens.png")')
    && view.includes('loadAvatarBitmap(17, "mittens-red.png")'));

check('settings screen exists', view.includes('private void drawSettings(')
  && view.includes('drawScreenHeader(canvas, "Настройки"'));
for (const label of ['Тема', 'Фигуры', 'Подсказки', 'Вибрация', 'Координаты']) {
  check(`settings contains ${label}`, view.includes(`"${label}"`));
}
check('settings cycle theme and piece style', view.includes('settings.setTheme(settings.getTheme().next())')
  && view.includes('settings.setPieceStyle(settings.getPieceStyle().next())')
  && view.includes('loadPieceBitmaps()'));
check('settings toggle hints, haptics and coordinates', view.includes('settings.setHints(')
  && view.includes('settings.setHaptics(') && view.includes('settings.setCoordinates('));
check('settings can reset the look', view.includes('settings.resetLook()')
  && view.includes('"Сбросить вид"'));

check('board is sized for the round display', /boardSize = unit \* 0\.66f/.test(view));
check('board is not hidden behind a dialog', view.includes('boardSize') && view.includes('isBoardPoint'));
check('tap-tap selection exists', view.includes('onTouchEvent') && view.includes('handleBoardTap')
  && view.includes('game.select(square)'));
check('auto-zoom reaches every legal target', view.includes('private int windowSpan()')
  && view.includes('Math.max(4, Math.min(8, needed))')
  && view.includes('game.getSelectedMoves()')
  && view.includes('windowStartFile') && view.includes('windowStartRank'));
check('legal move dots honor the hints setting', view.includes('settings.hintsEnabled()')
  && view.includes('drawTarget') && view.includes('drawCircle'));
check('last move is highlighted', view.includes('cLast') && view.includes('lastMove'));
check('check is highlighted', view.includes('cCheck') && view.includes('isKingAttacked'));
check('captured pieces are drawn', view.includes('getCapturedByWhite') && view.includes('getCapturedByBlack'));
check('coordinates are optional', view.includes('settings.coordinatesEnabled()')
  && view.includes('drawCoordinates'));
check('haptics are optional and fire on moves', view.includes('performHaptic(')
  && view.includes('settings.hapticsEnabled()') && view.includes('VIRTUAL_KEY')
  && view.includes('LONG_PRESS'));
check('ambient mode is supported', activity.includes('AmbientModeSupport')
  && view.includes('setAmbient') && view.includes('COLOR_AMBIENT'));

const bottomBar = (view.match(/private void drawBottomBar\([\s\S]*?\n    \}/) || [''])[0];
check('one menu button under the board', (bottomBar.match(/gameHits\.add/g) || []).length === 1,
  (bottomBar.match(/gameHits\.add/g) || []).length);
check('menu opens from the single button', bottomBar.includes('menuOpen = true'));
check('old corner buttons remain gone', !view.includes('menuRect') && !view.includes('flipRect'));

const menu = (view.match(/String\[\] items = \{[\s\S]*?\};/) || [''])[0];
for (const label of [
  'Новая партия',
  'Сменить бота',
  'Настройки',
  'Перевернуть',
  'Отменить ход',
  'Сдаться',
  'Полная доска',
]) {
  check(`menu contains ${label}`, menu.includes(label));
}
check('menu uses the current colour as its label', menu.includes('game.getColorChoice().label')
  && !menu.includes('Цвет:'));
check('menu actions are wired to real screens', view.includes('runMenuAction')
  && view.includes('openBots(Screen.GAME)') && view.includes('openSettings(Screen.GAME)')
  && view.includes('game.cycleColorAndNewGame()') && view.includes('game.flip()')
  && view.includes('game.undo()') && view.includes('game.resign()'));
check('menu is watch-native and hides underlying bars', view.includes('if (menuOpen)')
  && view.includes('drawBoard(canvas);') && view.includes('drawMenu(canvas);'));
check('menu has a close control', view.includes('closeX') && view.includes('menuOpen = false'));

check('promotion chooser exists', view.includes('drawPromotion') && view.includes('PieceType.QUEEN')
  && view.includes('game.playPromotion'));
check('game result overlay exists', view.includes('drawResult') && view.includes('resultHits'));
check('back button navigates screens and closes overlays', view.includes('boolean handleBack()')
  && view.includes('screen == Screen.BOTS || screen == Screen.SETTINGS')
  && view.includes('screen = returnScreen') && view.includes('menuOpen = false')
  && view.includes('game.clearSelection()'));

check('Stockfish runs off the UI thread', engine.includes('new Thread')
  && engine.includes('runAnalysis') && engine.includes('worker'));
check('bot reply is scheduled after the player move', controller.includes('startBotIfNeeded')
  && controller.includes('playMove(move)'));
check('undo removes a player/bot pair', controller.includes('int count = last.mover != playerSide ? 2 : 1'));
check('resign ends the game', controller.includes('void resign()') && controller.includes('resultText = "Вы сдались"'));
check('selected bot and colour are persisted', controller.includes('settings.getBot()')
  && controller.includes('settings.getColorChoice()') && controller.includes('settings.setBot(value)')
  && controller.includes('settings.setColorChoice(value)'));
check('main activity wires settings into the app', activity.includes('new WatchSettings(this)')
  && activity.includes('new GameController(this, settings, this)')
  && activity.includes('new ChessView(this, game, settings)'));

check('watch README documents setup screens and build', readme.includes('Bots')
  && readme.includes('Settings') && readme.includes('assembleDebug')
  && readme.includes('assembleRelease'));

check('watch home screenshot exists', exists('docs/screenshots/wear-home.png'));
check('watch menu screenshot exists', exists('docs/screenshots/wear-menu.png'));
check('watch bots screenshot exists', exists('docs/screenshots/wear-bots.png'));
check('watch settings screenshot exists', exists('docs/screenshots/wear-settings.png'));
check('watch long-range screenshot exists', exists('docs/screenshots/wear-long-range.png'));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
