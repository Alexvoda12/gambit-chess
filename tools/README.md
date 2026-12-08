# Chessy tools

Run these from the project root with Node.js in `PATH`.

- `tools/build-stockfish-light.sh` — builds the Stockfish 19 Light UCI executable for `arm64-v8a` and `x86_64`, then stages it in `app/src/main/jniLibs` and `build/native/lib`. Requires Android NDK r27c.

- `node tools/engine-test.js` — engine, SAN, AI and review-core regression tests.
- `node tools/analysis-arrows-test.js` — best-move/threat arrow, merge and recalculation regression tests.
- `node tools/version-test.js` — keeps the settings/About version in sync with `versionName`.
- `node tools/routes-test.js` — web URL map for `/home`, `/tasks`, `/lessons/{id}`, `/game/{id}` and deep links.
- `node tools/review-store-test.js` — review storage read/write regression tests.
- `node tools/review-auto-test.js` — review auto-start, progress forwarding and cancellation regression tests.
- `node tools/stats-test.js` — rating snapshot, archive completeness and game-deletion regression tests.
- `node tools/puzzle-promotion-test.js` — puzzle promotion selection and alternative-mate regression tests.
- `node tools/hint-test.js` — asynchronous hint worker, cancellation and UI-state regression tests.
- `node tools/game-over-test.js` — result-modal delay, final-move label and confetti fade-out regression tests.
- `node tools/performance-test.js` — low-end device detection, effect budget, board reuse and scroll/save hot-path regression tests.
- `node tools/perft.js` — move generator perft suite.
- `node tools/validate-puzzles.js` — validates the built-in `PUZZLES` from `data.js` by default. A Lichess candidate file can be passed explicitly:
  `node tools/validate-puzzles.js path/to/puzzle_candidates.json path/to/puzzle_selected.json`
- `python3 tools/filter-puzzles.py --input path/to/lichess_puzzles.csv.zst` — builds a candidate JSON from a Lichess puzzle export. The database is not bundled; download the CC0 export first. Plain `.csv` and `.gz` inputs are also accepted.
