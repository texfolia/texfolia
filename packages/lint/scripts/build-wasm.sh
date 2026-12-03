#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${PKG_DIR}/../.." && pwd)"
OUT_DIR="${PKG_DIR}/src/wasm"

mkdir -p "${OUT_DIR}"

cargo build \
  --manifest-path "${REPO_ROOT}/Cargo.toml" \
  --locked \
  -p texfolia_wasm \
  --profile wasm \
  --target wasm32-unknown-unknown

wasm-bindgen \
  --target web \
  --out-dir "${OUT_DIR}" \
  --out-name texfolia_wasm \
  "${REPO_ROOT}/target/wasm32-unknown-unknown/wasm/texfolia_wasm.wasm"

rm -f "${OUT_DIR}/.gitignore" "${OUT_DIR}/package.json"

echo "Built texfolia_wasm artifacts into ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
