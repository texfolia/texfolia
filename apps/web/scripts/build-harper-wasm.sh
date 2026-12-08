#!/usr/bin/env bash
# Refreshes the checked-in spelling and grammar module from
# crates/texfolia_harper. Turbo builds it (or restores it from cache) into
# target/texfolia-harper.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
OUT_DIR="${SCRIPT_DIR}/../src/lib/editor/spelling/wasm"

(cd "${REPO_ROOT}" && bun run --silent turbo run bindings --filter=texfolia_harper)

mkdir -p "${OUT_DIR}"
for file in harper.js harper.d.ts harper_bg.wasm harper_bg.wasm.d.ts; do
  cp "${REPO_ROOT}/target/texfolia-harper/${file}" "${OUT_DIR}/${file}"
done

echo "Copied texfolia_harper artifacts into ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
