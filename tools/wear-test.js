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
check('wear package is com.gambit.chess.wear', gradle.includes("applicationId 'com.gambit.chess.wear'"));
check('wear version is 0.3.0', versionName === '0.3.0', versionName);
check('wear versionCode is 4', versionCode === '4', versionCode);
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
  && view.includes('"Выбери соперника"') && view.includes('drawBotTabs')
  && view.includes('drawProcessorCard'));
for (const name of ['Тим', 'Мэри', 'Марк', 'Борис', 'София', 'Аиша', 'Елена',
  'Дэниел', 'Рафаэль', 'Анна', 'Зоя', 'Оскар', 'Мия', 'Клара', 'Джей',
  'Александр', 'Движок']) {
  check(`bot roster contains ${name}`, controller.includes(`"${name}"`));
}
check('bot profiles carry strength and search settings', controller.includes('enum Bot {')
  && controller.includes('bot.depth') && controller.includes('bot.movetime')
  && controller.includes('String subtitle()') && controller.includes('processorRating')
  && controller.includes('activeDepth()') && controller.includes('activeMovetime()'));
check('bot portraits match the phone roster',
  fs.readdirSync(path.join(wear, 'src/main/assets/avatars')).filter((file) => file.endsWith('.png')).length === 16);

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
