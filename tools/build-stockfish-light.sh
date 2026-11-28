#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Android/Sdk}}"
NDK_ROOT="${ANDROID_NDK_HOME:-$SDK_ROOT/ndk/27.2.12479018}"
TOOLCHAIN_BIN="$NDK_ROOT/toolchains/llvm/prebuilt/linux-x86_64/bin"
BUILD_JOBS="${BUILD_JOBS:-4}"

if [[ ! -x "$TOOLCHAIN_BIN/aarch64-linux-android29-clang++" ]]; then
    printf 'Android NDK r27c is required: %s\n' "$NDK_ROOT" >&2
    exit 1
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
git clone --branch v0.6.1 --depth 1 https://github.com/lichess-org/dart-multistockfish.git "$WORK_DIR/multistockfish"

PACKAGE="$WORK_DIR/multistockfish/pkgs/multistockfish_light/ios/multistockfish_light/Sources/multistockfish_light"
SOURCE="$PACKAGE/StockfishLight/src"
cp "$PACKAGE/sfio.cpp" "$PACKAGE/sfio.h" "$PACKAGE/sfio_config.h" "$SOURCE/"
sed -i '/^[[:space:]]*engine\.cpp score\.cpp memory\.cpp$/s/$/ sfio.cpp/' "$SOURCE/Makefile"
sed -i '/LDFLAGS += -static-libstdc++/s/$/ -Wl,-z,max-page-size=16384/' "$SOURCE/Makefile"

PATH="$TOOLCHAIN_BIN:$PATH" make -C "$SOURCE" net

build_abi() {
    local arch="$1"
    local abi="$2"
    PATH="$TOOLCHAIN_BIN:$PATH" make -C "$SOURCE" clean
    PATH="$TOOLCHAIN_BIN:$PATH" make -C "$SOURCE" -j"$BUILD_JOBS" build ARCH="$arch" COMP=ndk
    "$TOOLCHAIN_BIN/llvm-strip" --strip-unneeded "$SOURCE/stockfish"
    mkdir -p "$PROJECT_ROOT/app/src/main/jniLibs/$abi" "$PROJECT_ROOT/build/native/lib/$abi"
    cp "$SOURCE/stockfish" "$PROJECT_ROOT/app/src/main/jniLibs/$abi/libstockfish.so"
    cp "$SOURCE/stockfish" "$PROJECT_ROOT/build/native/lib/$abi/libstockfish.so"
}

build_abi armv8 arm64-v8a
build_abi x86-64 x86_64