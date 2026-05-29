#!/usr/bin/env bash
# Build Gemma model as WebAssembly (wasm) for browser use
set -e
REPO_ROOT="$(dirname "$(realpath "${BASH_SOURCE[0]}")")/../external/gemma.cpp"
BUILD_DIR="$REPO_ROOT/build-wasm"
# Ensure emscripten is available (emcmake, emmake)
if ! command -v emcmake >/dev/null 2>&1; then
  echo "Emscripten not found in PATH. Please install it first (https://emscripten.org/docs/getting_started/downloads.html)"
  exit 1
fi
# Create build directory
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"
# Configure with emcmake
emcmake cmake -S "$REPO_ROOT" -B "$BUILD_DIR" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF
# Build using emmake
emmake make -C "$BUILD_DIR" -j$(nproc) gemma
# The resulting wasm module will be at $BUILD_DIR/gemma.wasm
echo "WebAssembly build completed. Output: $BUILD_DIR/gemma.wasm"
