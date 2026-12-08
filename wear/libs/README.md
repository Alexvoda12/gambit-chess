# Wear dependencies

These jars are vendored so the watch module builds without JitPack:

- `chesslib-1.3.7.jar` — chess rules, FEN, legal moves and SAN. Apache-2.0.
  Source: https://github.com/bhlangonijr/chesslib
- `commons-lang3-3.18.0.jar` — chesslib runtime dependency. Apache-2.0.
  Source: https://commons.apache.org/proper/commons-lang/

`libstockfish.so` under `src/main/jniLibs/armeabi-v7a` is built from
`lichess-org/dart-multistockfish` with the same script used by the phone app,
with `ARCH=armv7` and Android NDK r27c. The x86_64 binary is shared with the
phone app for emulator testing.
