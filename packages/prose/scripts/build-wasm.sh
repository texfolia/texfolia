#!/usr/bin/env bash
# Refreshes the checked-in module from crates/texfolia_prose_wasm. Turbo builds
# it (or restores it from cache) into target/texfolia-prose-wasm.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${PKG_DIR}/../.." && pwd)"
OUT_DIR="${PKG_DIR}/src/wasm"

(cd "${REPO_ROOT}" && bun run --silent turbo run build:prose-wasm)

mkdir -p "${OUT_DIR}"
for file in prose.js prose.d.ts prose_bg.wasm prose_bg.wasm.d.ts; do
  cp "${REPO_ROOT}/target/texfolia-prose-wasm/${file}" "${OUT_DIR}/${file}"
done

echo "Copied texfolia_prose_wasm artifacts into ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
