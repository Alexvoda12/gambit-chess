# Gambit Chess for Wear OS

Native Wear OS companion for the phone game. It runs standalone on the watch:
no phone, WebView or network is required for play. When the paired phone has
Gambit installed, Google Play services Wearable Data Layer keeps the current
game and the player's settings in sync.

The first target is the Samsung Galaxy Watch7 (`SM-L715F`, 498×498 round,
Android 17 / SDK 37, `armeabi-v7a`). The app is a normal Android watch app and
can be installed with `adb install -r`.

## App screens

The watch app has a proper home shell instead of dropping straight onto a board:

- **Home** — Gambit wordmark, selected opponent card, colour pills, a large
  **Играть / Продолжить** button, and shortcuts to **Боты** and **Настройки**.
- **Bots** — the complete phone roster in one scrollable list. The adjustable
  **Движок** is always first, followed by all 16 human opponents from weakest
  to strongest. Swipe the list to scroll; the engine has inline − / + controls
  for its 600–2800 rating. Names, ratings, portraits and styles match the phone
  game; the selected opponent is saved and used for the next game.
- **Settings** — theme (Gambit / Ночь / Классика), piece set (Ночь / Классика /
  День), legal-move hints, vibration, board coordinates, a sync status/refresh
  row, and a look reset.
- **Game** — the board, compact status pill, opponent shortcut, captured row
  and one large **Меню** button.

All three screens fit the round 454 and 498 px displays. Theme, pieces, hints,
haptics and coordinates are stored in `SharedPreferences` and survive restarts.

## Controls

- **Tap a piece, then tap a destination.** There is no drag gesture.
- Selecting a piece zooms to a **4×4 window** around it. The legal moves are
  shown as large dots.
- Bishops, rooks, queens and long pawn moves expand that window when needed,
  so every legal destination stays reachable instead of being cut off.
- Tap the same piece again, swipe back, or press the watch's back button to
  return to the full 8×8 board.
- The top-left chevron returns home. The opponent avatar on the right opens
  the bot picker.
- The **Меню** button under the board opens new game, bot picker, settings,
  colour, flip, undo, resign and full-board actions.
- The last move, check, captured pieces and game result are shown on the board.
- The watch vibrates after every move; a check uses a longer vibration.
  Vibration and hints can be disabled in Settings.
- Ambient mode dims the board instead of keeping the screen fully awake.

## Phone sync

The watch and phone use the Google Play services **Wearable Data Layer**:

- The phone publishes a gzipped snapshot of games, rating, profile and settings
  to the `/gambit/phone_state` data item.
- The watch publishes its current game and changed settings to
  `/gambit/watch_state`. Only settings the player changed on the watch are
  applied on the phone, so default watch values cannot overwrite a custom phone
  setup.
- A game played or continued on the watch is merged into the phone archive with
  its moves, result and rating delta. Opening an unfinished phone game on the
  watch continues the same record.
- The **Синхронизация** row in Settings shows **телефон**, **обмен…**,
  **нет связи** or **нет Play Services**. Tapping it requests a fresh exchange.

Sync is optional and does not block offline play. Both APKs must share the
package `com.gambit.chess` and the Gambit signing key; the old
`com.gambit.chess.wear` package is retired.

The board is sized to stay inside the round display. The menu button is the
only control below it, so nothing important sits in the clipped corners.

## Build

```bash
export ANDROID_HOME=$HOME/Android/Sdk
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk
./gradlew :wear:assembleDebug
```

Debug APK:

```text
wear/build/outputs/apk/debug/wear-debug.apk
```

Signed release APK:

```bash
./gradlew :wear:assembleRelease
```

```text
wear/build/outputs/apk/release/wear-release.apk
```

Install on a connected watch:

```bash
adb -s <watch-serial> install -r wear/build/outputs/apk/release/wear-release.apk
```

## Engine

- Chess rules and move generation: vendored `chesslib-1.3.7`.
- Bot: native Stockfish, built for the watch's 32-bit ARM ABI.
- Binaries: `src/main/jniLibs/armeabi-v7a/libstockfish.so` (watch) and
  `x86_64/libstockfish.so` (emulator).
- The app copies the native library path from `nativeLibraryDir`; no network
  or external engine process is used.
- Provenance and rebuild notes: `libs/README.md`.

## Source layout

```text
wear/src/main/java/com/gambit/chess/wear/
├── MainActivity.java      # FragmentActivity, ambient support, sync wiring
├── GameController.java    # chesslib game state, bot turns, undo, result, sync
├── WatchSettings.java     # persisted theme, pieces, bot, colour, dirty sync
├── WearSyncClient.java    # Google Play services Wearable Data Layer
├── ChessView.java         # home, bots, settings and board screens
└── StockfishEngine.java   # UCI wrapper for the native binary
```

## Tests

Static wear checks:

```bash
node tools/wear-test.js
```

They verify the watch module, manifest, ABI binaries, bot roster, home/bots/
settings screens, persisted appearance settings, board layout rules,
tap-tap/zoom code, menu actions, haptics, ambient support and the Wearable Data
Layer bridge. The normal phone suite remains available through
`for t in tools/*-test.js; do node "$t"; done`.

## Version

Current watch build: **1.3.26** (`versionCode 71`), package
`com.gambit.chess`. The watch and phone intentionally share a package and the
Gambit signer so Google Play services can sync them. Installing this build
alongside the old `com.gambit.chess.wear` app creates a second watch app; remove
the old package after verifying the new one.
