#!/usr/bin/env bash
# Refreshes the checked-in browser module from crates/texfolia_wasm. Turbo
# builds it (or restores it from cache) into target/texfolia-wasm.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${PKG_DIR}/../.." && pwd)"
OUT_DIR="${PKG_DIR}/src/wasm"

(cd "${REPO_ROOT}" && bun run --silent turbo run bindings --filter=texfolia_wasm)

mkdir -p "${OUT_DIR}"
for file in texfolia_wasm.js texfolia_wasm.d.ts texfolia_wasm_bg.wasm texfolia_wasm_bg.wasm.d.ts; do
  cp "${REPO_ROOT}/target/texfolia-wasm/${file}" "${OUT_DIR}/${file}"
done

echo "Copied texfolia_wasm artifacts into ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
