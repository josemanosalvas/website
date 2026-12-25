#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
rustc +1.88.0 edges.rs --target wasm32-unknown-unknown --crate-type cdylib \
  -C opt-level=s -C target-feature=+simd128 -C panic=abort -C strip=symbols \
  -C link-arg=-zstack-size=4096 -o ../../src/edges.wasm
