const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const www = path.join(root, 'app/src/main/assets/www');
const manifest = fs.readFileSync(path.join(root, 'app/src/main/AndroidManifest.xml'), 'utf8');
const index = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(www, 'css/app.css'), 'utf8');
const features = fs.readFileSync(path.join(www, 'js/features.js'), 'utf8');
const app = fs.readFileSync(path.join(www, 'js/app.js'), 'utf8');
const review = fs.readFileSync(path.join(www, 'js/review.js'), 'utf8');
const landscapePhone = css.slice(css.indexOf('/* ================= PHONE LANDSCAPE'));

let ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('OK  ', name); }
  else { fail++; console.log('FAIL', name, extra == null ? '' : extra); }
}

check('manifest does not lock portrait orientation', !/android:screenOrientation\s*=\s*"portrait"/.test(manifest));
check('manifest keeps rotation in-process', /android:configChanges="[^"]*orientation[^"]*"/.test(manifest));
check('manifest handles screen size changes', /android:configChanges="[^"]*screenSize[^"]*"/.test(manifest));
check('manifest handles screen layout changes', /android:configChanges="[^"]*screenLayout[^"]*"/.test(manifest));
check('manifest declares resizeable activity', /android:resizeableActivity="true"/.test(manifest));
check('viewport covers display cutouts', /viewport-fit=cover/.test(index));

const landscapeBlock = css.slice(css.indexOf('/* ---- Landscape chess'), css.indexOf('/* ---- Tablets and desktop'));
check('landscape game screen uses a side panel', /\.game-screen \.game-body\s*\{[^}]*display:\s*grid/.test(landscapeBlock));
check('landscape game grid places the board on the left', /grid-template-areas:[^;]*"board note"/.test(landscapeBlock));
check('landscape puzzle screen uses a side panel', /\.puzzle-screen \.screen-body\s*\{[^}]*display:\s*grid/.test(landscapeBlock));
check('landscape puzzle grid keeps the board in its own column', /"main meta"/.test(landscapeBlock));
check('landscape board is limited by viewport height', /min\(64%, calc\(100dvh - 96px\)/.test(landscapeBlock));
check('landscape board is limited by viewport width', /min\(64%, calc\(100vh - 96px\)/.test(landscapeBlock));

check('desktop rail breakpoint exists', /@media \(min-width: 760px\) and \(min-height: 560px\)/.test(css));
check('desktop rail turns tabs into a left column', /\.tabbar\s*\{[^}]*flex-direction:\s*column/.test(css));
check('desktop content clears the rail', /#app\s*\{[^}]*padding-left:\s*176px/.test(css));
check('desktop app fills the window', /@media \(min-width: 760px\) and \(min-height: 560px\)[\s\S]*?#app\s*\{[^}]*max-width:\s*none/.test(css));
check('desktop rail sits at the window edge', /@media \(min-width: 760px\) and \(min-height: 560px\)[\s\S]*?\.tabbar\s*\{[^}]*left:\s*0/.test(css));
check('desktop rail is wide enough for labels beside icons', /@media \(min-width: 760px\) and \(min-height: 560px\)[\s\S]*?\.tabbar\s*\{[^}]*width:\s*176px/.test(css));
check('desktop rail puts labels beside icons', /@media \(min-width: 760px\) and \(min-height: 560px\)[\s\S]*?\.tab\s*\{[^}]*flex-direction:\s*row/.test(css));
check('desktop screens fill the space right of the rail', /\.screen\s*\{[^}]*left:\s*176px[^}]*right:\s*0[^}]*max-width:\s*none/.test(css));
check('desktop screen content is capped and centered', /\.screen > \.screen-body\s*\{[^}]*max-width:\s*1240px[^}]*margin-left:\s*auto/.test(css));
check('desktop content stays centered on ultra-wide screens', /\.view\s*\{[^}]*max-width:\s*1360px[^}]*margin:\s*0 auto/.test(css));
check('page background matches the app edge', /--bg-outer:\s*#201f1c/.test(css) && /body\s*\{[^}]*background:\s*var\(--bg-outer\)/.test(css));
check('home dashboard has two columns', /\.home-page\s*\{[^}]*grid-template-columns:\s*minmax\(300px, 360px\) minmax\(0, 1fr\)/.test(css));
check('home opponents wrap into a grid', /\.home-opponents \.bot-scroller\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill/.test(css));
check('mobile home keeps one ordered column', /\.home-page \{ display: flex; flex-direction: column; \}/.test(css) && /\.home-page > \.home-col-left \{ display: contents; \}/.test(css));
check('landscape home has a play column on the right', /\.home-page \{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(290px, 40%\)/.test(landscapePhone) && /\.home-play-group \{ grid-column: 2/.test(landscapePhone));
check('landscape home feeds the left column in one stack', /\.home-col-left \{ display: block; grid-column: 1/.test(landscapePhone));
check('landscape puzzles split rating and categories', /\.puzzles-page \{[^}]*grid-template-columns:\s*minmax\(0, \.95fr\)/.test(landscapePhone));
check('landscape lesson puts the board beside the text', /\.lesson-screen \.lesson-board \{[^}]*position: absolute/.test(landscapePhone) && /\.lesson-screen \.lesson-content \{[^}]*padding-left/.test(landscapePhone));
check('short landscape phones keep the start button visible', /max-height: 380px\)[\s\S]*?\.play-cta \{ height: 38px/.test(css));
check('tablet breakpoint exists', /@media \(min-width: 700px\)/.test(css));
check('desktop breakpoint exists', /@media \(min-width: 1100px\)/.test(css));
check('tablet app frame widens', /@media \(min-width: 700px\)[\s\S]*?#app\s*\{\s*max-width:\s*720px/.test(css));
check('desktop app frame widens', /@media \(min-width: 1100px\)[\s\S]*?#app\s*\{\s*max-width:\s*960px/.test(css));
check('tablet sheets widen', /@media \(min-width: 700px\)[\s\S]*?\.sheet\s*\{\s*max-width:\s*640px/.test(css));
check('safe areas are respected in landscape', /env\(safe-area-inset-left\)/.test(css) && /env\(safe-area-inset-right\)/.test(css));
check('landscape phones use the full width', /max-height:\s*560px\)[\s\S]*?max-width:\s*100%/.test(css));

const feedbackAt = features.indexOf('id="puzzleFeedback"');
const puzzleMainAt = features.indexOf('class="puzzle-main"');
check('puzzle feedback can live beside the board', feedbackAt > 0 && puzzleMainAt > 0 && feedbackAt < puzzleMainAt);
check('puzzle board still mounts inside puzzle-main', /class="puzzle-main"[\s\S]{0,200}id="puzzleBoard"/.test(features));
check('desktop header shows the app name', /class="topbar-brand"/.test(index));
check('home play card and history live in separate groups', /home-play-group/.test(app) && /home-puzzle-group/.test(app));
check('home feed is grouped for landscape columns', /class="home-col-left"/.test(app));
check('puzzles page groups categories and daily challenge', /class="puzzles-cats"/.test(app) && /class="puzzles-daily"/.test(app));

const analysisDesktop = css.slice(css.indexOf('/* ================= ANALYSIS:'));
check('analysis board and coach panel form two columns', /grid-template-areas:\s*"board side"/.test(analysisDesktop));
check('analysis board is limited by viewport height', /min\(64%, calc\(100dvh - 96px\), 760px\)/.test(analysisDesktop));
check('analysis coach panel scrolls independently', /\.analysis-screen \.analysis-side\s*\{[^}]*overflow-y:\s*auto/.test(analysisDesktop));
check('analysis board is wrapped for desktop columns', /class="analysis-main"[\s\S]{0,300}id="analysisBoard"/.test(features) && /class="analysis-side"/.test(features));
check('analysis review summary is mounted', /id="reviewSummary"/.test(features));
check('analysis review summary has a grid slot', /#reviewSummary \{ grid-area: summary; \}/.test(css));
check('browser review falls back to the local engine', /startBrowser/.test(review) && /Chessy JS/.test(review));

const gameDesktop = css.slice(css.indexOf('/* ================= DESKTOP GAME:'));
check('desktop game puts player strips around the board', /\.game-screen \.game-main\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/.test(gameDesktop));
check('desktop game puts moves and actions in a side panel', /\.game-screen \.game-side\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/.test(gameDesktop));
check('desktop game board is height-limited with strips', /calc\(100dvh - 96px - 2 \* var\(--game-pb-h\) - 12px\)/.test(gameDesktop));
check('game markup groups strips with the board', /class="game-main"[\s\S]{0,200}id="topPlayer"[\s\S]{0,400}id="gameBoard"[\s\S]{0,200}id="bottomPlayer"/.test(features));
check('short desktop game body stays compact', /max-width:\s*1000px/.test(gameDesktop));

console.log(`\n${ok} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
