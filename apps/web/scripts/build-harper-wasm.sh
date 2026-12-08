#!/usr/bin/env bash
# Rebuilds the checked-in Harper spelling and grammar WebAssembly module from
# apps/web/harper-wasm. Extracts the Brill model JSONs from the upstream
# harper-brill crate tarball so 34K lines of upstream model data stay out of
# git.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CRATE_DIR="${SCRIPT_DIR}/../harper-wasm"
TARGET_DIR="${CRATE_DIR}/target"
MODELS_DIR="${TARGET_DIR}/brill-models"
BINDGEN_DIR="${TARGET_DIR}/bindgen"
OUT_DIR="${SCRIPT_DIR}/../src/lib/editor/spelling/wasm"

HARPER_BRILL_VERSION="3.2.0"
HARPER_BRILL_SHA256="e1fcd4306560f4cf50c3e73e96a09a0fb503cd59213e158166fcaba62c1d1c85"
CRATE_TARBALL="${TARGET_DIR}/harper-brill-${HARPER_BRILL_VERSION}.crate"

mkdir -p "${TARGET_DIR}"

if [[ ! -f "${CRATE_TARBALL}" ]]; then
  curl -fsSL \
    "https://static.crates.io/crates/harper-brill/harper-brill-${HARPER_BRILL_VERSION}.crate" \
    -o "${CRATE_TARBALL}.tmp"
  mv "${CRATE_TARBALL}.tmp" "${CRATE_TARBALL}"
fi

echo "${HARPER_BRILL_SHA256}  ${CRATE_TARBALL}" | sha256sum -c -

mkdir -p "${MODELS_DIR}"
tar -xzf "${CRATE_TARBALL}" \
  -C "${MODELS_DIR}" \
  --strip-components=1 \
  "harper-brill-${HARPER_BRILL_VERSION}/trained_tagger_model.json" \
  "harper-brill-${HARPER_BRILL_VERSION}/trained_chunker_model.json"

HARPER_BRILL_MODELS_DIR="${MODELS_DIR}" \
  cargo build \
    --manifest-path "${CRATE_DIR}/Cargo.toml" \
    --profile=harper-wasm \
    --target=wasm32-unknown-unknown

rm -rf "${BINDGEN_DIR}"
wasm-bindgen \
  --target web \
  --out-dir "${BINDGEN_DIR}" \
  --out-name harper \
  "${TARGET_DIR}/wasm32-unknown-unknown/harper-wasm/texfolia_harper.wasm"

mkdir -p "${OUT_DIR}"
for file in harper.js harper.d.ts harper_bg.wasm harper_bg.wasm.d.ts; do
  cp "${BINDGEN_DIR}/${file}" "${OUT_DIR}/${file}"
done

echo "Built texfolia_harper artifacts into ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
