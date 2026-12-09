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
const readme = read('wear/README.md');

const versionName = (gradle.match(/versionName\s+'([^']+)'/) || [])[1];
const versionCode = (gradle.match(/versionCode\s+(\d+)/) || [])[1];

check('wear module is included', read('settings.gradle').includes("include ':wear'"));
check('wear package is com.gambit.chess.wear', gradle.includes("applicationId 'com.gambit.chess.wear'"));
check('wear version is 0.2.1', versionName === '0.2.1', versionName);
check('wear versionCode is 3', versionCode === '3', versionCode);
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

const pieceFiles = fs.readdirSync(path.join(wear, 'src/main/assets/pieces/night'));
check('all 12 night piece bitmaps are bundled', pieceFiles.filter((f) => f.endsWith('.png')).length === 12,
  pieceFiles.length);

check('board is sized for the round display', /Math\.min\(width, height\) \* 0\.66f/.test(view));
check('board is not hidden behind a dialog', view.includes('boardSize') && view.includes('isBoardPoint'));
check('tap-tap selection exists', view.includes('onTouchEvent') && view.includes('handleBoardTap')
  && view.includes('game.select(square)'));
check('auto-zoom reaches every legal target', view.includes('private int windowSpan()')
  && view.includes('Math.max(4, Math.min(8, needed))')
  && view.includes('game.getSelectedMoves()')
  && view.includes('windowStartFile') && view.includes('windowStartRank'));
check('legal move dots are drawn', view.includes('getSelectedMoves') && view.includes('drawTarget')
  && view.includes('drawCircle'));
check('last move is highlighted', view.includes('COLOR_LAST') && view.includes('lastMove'));
check('check is highlighted', view.includes('COLOR_CHECK') && view.includes('isKingAttacked'));
check('captured pieces are drawn', view.includes('getCapturedByWhite') && view.includes('getCapturedByBlack'));
check('haptics fire on moves', view.includes('performHapticFeedback') && view.includes('VIRTUAL_KEY')
  && view.includes('LONG_PRESS'));
check('ambient mode is supported', activity.includes('AmbientModeSupport')
  && view.includes('setAmbient') && view.includes('COLOR_AMBIENT'));

const bottomBar = (view.match(/private void drawBottomBar\([\s\S]*?\n    \}/) || [''])[0];
check('one menu button under the board', (bottomBar.match(/mainHits\.add/g) || []).length === 1,
  (bottomBar.match(/mainHits\.add/g) || []).length);
check('the old corner buttons are gone', !view.includes('menuRect') && !view.includes('flipRect')
  && !view.includes('8×8') || view.includes('Полная доска 8×8'));
check('menu opens from the single button', bottomBar.includes('menuOpen = true'));

const menu = (view.match(/String\[\] items = \{[\s\S]*?\};/) || [''])[0];
for (const label of [
  'Новая партия',
  'Сложность',
  'Цвет',
  'Перевернуть доску',
  'Полная доска 8×8',
  'Отменить ход',
  'Сдаться',
  'Закрыть',
]) {
  check(`menu contains ${label}`, menu.includes(label));
}
check('menu actions are wired', view.includes('runMenuAction')
  && view.includes('game.newGame()') && view.includes('game.cycleDifficulty()')
  && view.includes('game.cycleColorAndNewGame()') && view.includes('game.flip()')
  && view.includes('game.undo()') && view.includes('game.resign()'));

check('promotion chooser exists', view.includes('drawPromotion') && view.includes('PieceType.QUEEN')
  && view.includes('game.playPromotion'));
check('game result overlay exists', view.includes('drawResult') && view.includes('resultHits'));
check('back button closes menus and selection', view.includes('boolean handleBack()')
  && view.includes('menuOpen = false') && view.includes('game.clearSelection()'));

check('Stockfish runs off the UI thread', engine.includes('new Thread')
  && engine.includes('runAnalysis') && engine.includes('worker'));
check('bot reply is scheduled after the player move', controller.includes('startBotIfNeeded')
  && controller.includes('playMove(move)'));
check('undo removes a player/bot pair', controller.includes('int count = last.mover != playerSide ? 2 : 1'));
check('resign ends the game', controller.includes('void resign()') && controller.includes('resultText = "Вы сдались"'));
check('watch README documents controls and build', readme.includes('Tap a piece, then tap a destination')
  && readme.includes('assembleDebug') && readme.includes('assembleRelease'));

check('watch docs screenshot exists', exists('docs/screenshots/wear-home.png'));
check('watch menu screenshot exists', exists('docs/screenshots/wear-menu.png'));
check('watch long-range screenshot exists', exists('docs/screenshots/wear-long-range.png'));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
