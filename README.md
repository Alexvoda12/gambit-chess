<p align="center">
  <img src="docs/screenshots/home.png" alt="Gambit Chess home screen" width="100%">
</p>

<h1 align="center">Gambit Chess</h1>

<p align="center">
  Offline chess for Android and the browser.<br>
  Lessons, exams, puzzles, local Stockfish review — no account, no internet required.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.3.31-81b64c?style=flat-square" alt="Version 1.3.31">
  <img src="https://img.shields.io/badge/versionCode-76-4aa8df?style=flat-square" alt="versionCode 76">
  <img src="https://img.shields.io/badge/Wear%20OS-1.3.31-4285f4?style=flat-square" alt="Wear OS 1.3.31">
  <img src="https://img.shields.io/badge/Android-6.0%2B-3ddc84?style=flat-square" alt="Android 6.0+">
  <img src="https://img.shields.io/badge/play-offline-ff6b6b?style=flat-square" alt="Offline">
</p>

<p align="center">
  <a href="https://gambit-chess-deepdev.netlify.app/"><b>▶ Play in the browser — gambit-chess-deepdev.netlify.app</b></a>
</p>

---

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/game.png" alt="Game screen"></td>
    <td width="50%"><img src="docs/screenshots/analysis.png" alt="Analysis screen"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/review.png" alt="Game review with move annotations"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/mobile-game.png" alt="Phone portrait game"></td>
    <td width="50%"><img src="docs/screenshots/mobile-review.png" alt="Phone review"></td>
  </tr>
</table>

<table>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/lesson-path.png" alt="Lesson path with chapter banners, chess-piece nodes and progress"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/mobile-lessons.png" alt="Phone lesson path with the current lesson, locked lessons and a gold exam" width="34%"></td>
  </tr>
</table>

<p align="center"><sub>The course map replaces the old lesson rectangles: a coach header, flat chapter banners, a winding road, chess-piece nodes, gold exams and collapsed locked chapters. The 55 lessons and 9 bot-gated exams are unchanged.</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/theme-light.png" alt="Light interface theme"></td>
    <td width="50%"><img src="docs/screenshots/theme-dark.png" alt="Dark interface theme"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/theme-light-board.png" alt="Light theme with the paper board and minimal pieces"></td>
    <td width="50%"><img src="docs/screenshots/theme-dark-board.png" alt="Dark theme with the obsidian board and minimal pieces"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/appearance.png" alt="Appearance: interface, board and piece themes" width="52%"></td>
  </tr>
</table>

<p align="center"><sub>Appearance offers three interface palettes (warm, light, dark) next to the board and piece themes. The light and dark palettes pair with the paper and obsidian boards.</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/wear-home.png" alt="Native Wear OS home screen"></td>
    <td width="50%"><img src="docs/screenshots/wear-bots.png" alt="Native Wear OS bot picker with the full phone roster"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/wear-settings.png" alt="Native Wear OS settings"></td>
    <td width="50%"><img src="docs/screenshots/wear-menu.png" alt="Native Wear OS menu"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/wear-long-range.png" alt="Bishop selected with every long-range destination reachable" width="52%"></td>
  </tr>
</table>

<p align="center"><sub>Native Wear OS build: a full home screen and the complete phone bot roster, a full board that stays inside the round display, tap-tap moves with 4×4 zoom for short-range pieces, an expanded window for bishops, rooks, queens and long pawn moves, and one large menu button under the board.</sub></p>

Desktop uses a chess.com-style layout: a left navigation rail with icons and labels side by
side, wide multi-column content, player strips above and below the board, and a move panel
on the right.
Phone portrait keeps the compact single-column layout; landscape switches to
board-left / panel-right.

---

## Highlights

- **Play offline** against 20+ bots with a difficulty slider, clocks, hints, arrows and
  a full move history.
- **Native Wear OS build** for round watches: tap-tap moves, 4×4 auto-zoom, haptics,
  ambient mode and the same Gambit pieces, with no WebView or phone required.
- **Course**: 10 chapters, 55 lessons and 9 exams, gated by bot victories, plus two
  bonus bosses (Anna 1950 and Alexander 2800). The lessons are laid out as a winding
  Duolingo/chess.com-style map with a coach header, chapter banners, chess-piece nodes,
  gold gate exams and per-chapter progress. Locked chapters collapse into compact
  teasers instead of a wall of grey nodes; completed chapters can be replayed.
- **Puzzles**: daily challenge, rated puzzle categories, promotions and tactical motifs.
- **Streak reminders**: local Android notifications run a Duolingo-style pressure loop with four touchpoints a day (10:30, 14:30, 18:30, 22:45), a 20-minute "you opened and left" nudge, and loss/guilt follow-ups on days 2, 3, 7 and 14. Copy rotates around the King mascot, uses the player's real streak, lessons, puzzles and rating, and escalates from green to orange to red. The whole system can be disabled or previewed in Settings; lesson mechanics are untouched.
- **Game review**: local Stockfish analysis with accuracy, blunder/mistake badges,
  best-move arrows, an evaluation graph and key moments. Finished games are reviewed
  automatically when opened.
- **Country picker**: 197 countries and territories with searchable names and flags.
- **Responsive engine**: in the Android APK bot replies run on native Stockfish with
  the same depth/time curve as the watch (up to depth 14 and 1.88 s), plus a
  rating-mapped chess.com-style `Skill Level` 0–20 and a controlled blunder
  layer for weak bots. The browser keeps the JavaScript engine.
  Analysis arrows and browser review still run in Web Workers, so the menu, pause
  and navigation stay instant while the bot thinks.
- **Mittens special opponent**: stays at 300 for its first 20 moves, throws those moves heavily, then snaps
  to 2800 Patricia on move 21 with red glowing eyes. From the first move it asks Stockfish for MultiPV
  candidates and, as the ramp rises, prefers checks, king attacks and pieces
  thrown forward — including sacrifices — while avoiding simplification. Being
  down material increases the aggression bias. The result is a home-grown
  Patricia-style attacker rather than a separate 3500 engine. Mittens is
  available on both phone and watch and syncs like every other bot. It is a
  standalone opponent with its own orange-kitten portrait and a dedicated
  «Особый бот» card, not a variant of the adjustable engine.
- **Board themes**: green, wood, blue, lavender, night, maple, plus a dark board
  (`#131f24` / `#23353b`) and a light board (`#ffffff` / `#f2f4f5`). The two new
  boards swap the classic yellow last-move/hint tint for a cool blue accent so it
  does not turn olive on the dark squares, and their hint/best/threat arrows use
  matching blue, mint and coral tones. Board arrows are drawn under the pieces,
  so an arrow comes out from behind the piece it starts on instead of cutting
  across its artwork, and the tip stops at the edge of a piece on the target
  square so the head stays visible on captures too.
- **Piece themes**: *classic* (one universal outlined set) or *minimal* (adapts to the
  board: outlined black pieces on the dark board, outlined white pieces on the light board,
  and on the classic boards white pieces come from the night set while black pieces come
  from the day set). Both board and piece themes live in More → Appearance, with a live board preview.
- **Interface themes**: *warm* (the original look), *light* (white `#ffffff` surfaces,
  deeper green accents, dark system icons on Android) and *dark* (blue-black `#131f24`
  that matches the dark board). Every screen, sheet and modal uses the same palette, and
  the choice is remembered between launches.
- **Responsive UI**: phone, tablet and desktop. Rotation is supported everywhere.

---

## Run in the browser

The web build is plain static files under `app/src/main/assets/www`.

```bash
# from the repository root
python3 -m http.server 8765 --directory app/src/main/assets/www
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765).

Any static server works, for example:

```bash
npx serve app/src/main/assets/www
```

> In a browser the native Stockfish bridge is not available, so bot replies and
> game review fall back to the bundled JavaScript engine. On Android both use the
> native `libstockfish.so` engine; bot searches get their own Stockfish process so
> review analysis cannot cancel a move.

---

## Build the Android APK

Requirements:

- JDK 17
- Android SDK 34
- Gradle 8.10.2 (or use the bundled wrapper)

### Debug APK

```bash
./gradlew assembleDebug
```

Output: `app/build/outputs/apk/debug/app-debug.apk`

Install on a connected device:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

### Signed release APK

Release signing reads `keystore.properties` and the keystore file from the project
root. Neither is committed to this repository.

1. Create a keystore:

```bash
mkdir -p build
keytool -genkeypair -v \
  -keystore build/gambit.keystore \
  -alias gambit \
  -keyalg RSA -keysize 2048 \
  -validity 10000
```

2. Create `keystore.properties`:

```properties
storeFile=build/gambit.keystore
storePassword=YOUR_STORE_PASSWORD
keyAlias=gambit
keyPassword=YOUR_KEY_PASSWORD
```

3. Build:

```bash
./gradlew assembleRelease
```

Output: `app/build/outputs/apk/release/app-release.apk`

```bash
adb install -r app/build/outputs/apk/release/app-release.apk
```

You can also open the project in Android Studio and use **Build > Build App Bundles / APKs**.

---

## Wear OS

The `wear` module is a native Wear OS app with package `com.gambit.chess`.
It is standalone: no phone, WebView, or network is required for play. When a
paired phone has the Gambit app, Google Play services Wearable Data Layer syncs
the current game, settings and the phone game archive between both devices.

```bash
export ANDROID_HOME=$HOME/Android/Sdk
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk
./gradlew :wear:assembleDebug
adb install -r wear/build/outputs/apk/debug/wear-debug.apk
```

Signed release:

```bash
./gradlew :wear:assembleRelease
adb install -r wear/build/outputs/apk/release/wear-release.apk
```

The watch build now has a normal app shell: a **Home** screen with the
selected opponent, colour and a large **Играть / Продолжить** button; a
dedicated **Bots** screen with one scrollable list — the adjustable **Движок**
first, then all 16 human opponents from weakest to strongest — and a
**Settings** screen with Gambit / Ночь / Классика themes, three piece sets,
move hints, vibration and board coordinates. Choices persist between launches.

Controls: tap a piece, then tap a destination. Selecting a piece zooms to a
4×4 window with large legal-move dots; bishops, rooks, queens and long pawn
moves expand it so every legal destination is reachable. Back returns home or
to the full board. A single **Меню** button under the board opens new game, bot
picker, settings, colour, flip, full board, undo and resign. The watch vibrates
on every move and supports ambient mode.

The watch build is tuned for the Samsung Galaxy Watch7 (`SM-L715F`, 498×498
round, `armeabi-v7a`) and bundles a 32-bit Stockfish binary. See
[`wear/README.md`](wear/README.md) for architecture and engine notes.

---

## Tests

All tests run with Node.js and need no network:

```bash
for t in tools/*-test.js; do node "$t"; done
```

Main suites:

| Suite | What it covers |
| --- | --- |
| `engine-test.js` | chess rules, PGN, Stockfish bridge |
| `bot-engine-queue-test.js` | bot searches run off the UI thread, pausing cancels them |
| `captures-test.js` | captured pieces and material advantage after promotions |
| `puzzle-hint-test.js` | hint arrow is cleared by the solving move |
| `copy-text-test.js` | PGN copy falls back from the Clipboard API and reports failure |
| `puzzle-next-test.js` | a new puzzle starts without the previous last-move highlight |
| `review-graph-test.js` | taps on the review graph map to the curve points (edges included) |
| `review-power-profile-test.js` | an unmeasured engine speed is never shown as "0 тыс. узл/с" |
| `plural-moves-test.js` | the move history counter uses the Russian plural forms |
| `engine-parse-square-test.js` | invalid squares return -1 (no NaN) at the API boundary |
| `storage-test.js` | save/migration of games, settings and progress |
| `lesson-course-test.js` | 55 lessons, 9 exams, gating |
| `lesson-path-test.js` | path geometry, gates, bonus nodes and piece icons |
| `lesson-close-test.js` | closing a lesson keeps refs clean and restores the map scroll |
| `review-browser-test.js` | browser fallback game review |
| `responsive-test.js` | phone / tablet / desktop layout rules |
| `avatar-assets-test.js` | 16 upscaled RGBA portraits and their cache-busting |
| `notifications-test.js` | streak reminder timing, escalation copy and Android permission flow |
| `drop-animation-test.js` | drag-and-drop move handling |
| `wear-test.js` | native Wear OS module, home/bots/settings screens, persisted themes, round layout, tap-tap/zoom, menu, engine ABIs, haptics and ambient support |

---

## Project layout

```text
gambit-chess/
├── app/src/main/
│   ├── java/com/gambit/chess/   # WebView host and native Stockfish bridge
│   ├── jniLibs/                 # libstockfish.so (arm64-v8a, x86_64)
│   ├── res/                     # launcher icons, theme, strings
│   └── assets/www/              # the whole web application
│       ├── index.html
│       ├── css/app.css
│       ├── js/                  # engine, UI, lessons, review, features
│       ├── fonts/ and img/      # offline fonts, pieces, avatars, flags
│       └── *.json               # puzzles, lessons, review templates
├── wear/                        # native Wear OS app (com.gambit.chess)
│   ├── src/main/java/           # MainActivity, GameController, WatchSettings, ChessView, engine
│   ├── src/main/jniLibs/        # 32-bit ARM + x86_64 Stockfish binaries
│   ├── src/main/assets/         # night, classic and day piece art
│   └── README.md                # watch build, controls and engine notes
├── docs/screenshots/            # screenshots used in this README
├── tools/                       # Node test harness and helpers
├── design/                      # icon sources (SVG) and design assets
├── gradlew / gradle/wrapper/    # Gradle wrapper
└── build.gradle / settings.gradle
```

### How it works

- `MainActivity.java` loads the web app from a stable local HTTPS origin so
  `localStorage` and fonts behave like a real website.
- `GambitNative` is the JavaScript bridge for the native Stockfish engine and
  game-review requests.
- Reviews are stored in IndexedDB and reused when a game is reopened.
- The UI is dependency-free HTML, CSS and JavaScript.

---

## Version

Current phone release: **1.3.30** (`versionCode 76`), package `com.gambit.chess`.

Current watch release: **1.3.30** (`versionCode 76`), package `com.gambit.chess`.
The watch and phone intentionally share a package so the Wearable Data Layer
can sync them; the old `com.gambit.chess.wear` package is retired.

### Watch sync

Phone: **Настройки → Устройства → Синхронизация с часами**. The phone sends a
compressed snapshot of games, rating, profile and settings through Google Play
services. Watch: the **Синхронизация** row in Settings shows the connection and
starts a manual refresh. A game continued on the watch is merged back into the
phone archive with its result and rating change. Both APKs must use the same
package and signer; the existing Gambit signer is unchanged.

<p align="left">
  <img src="docs/screenshots/icon.png" alt="Gambit app icon" width="88">
</p>

The launcher icon is drawn as vector art in `design/` (see `design/icon.svg`, the
adaptive/monochrome layers and `design/icon-watch.svg`) and rasterised into Android
resources and web favicons with `python3 tools/make-icon.py` (requires `resvg`). The
mark is the classic knight from the built-in `classic` piece set on a lime field.

Prebuilt APK files are not committed to the repository. Build one with the
commands above.

---

## License

No open-source license has been selected yet. Contact the author before reusing
the code or assets.
