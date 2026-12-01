#!/usr/bin/env bash
# Builds the WASM module into bench/rust/pkg (and refreshes Cargo.lock).
# --small builds a size-optimized module into bench/rust/pkg-small instead.
set -euo pipefail
cd "$(dirname "$0")"
if [ "${1:-}" = --small ]; then
  docker build --build-arg OPT_LEVEL=z --output "type=local,dest=pkg-small" .
  rm pkg-small/Cargo.lock
  ls -l pkg-small
else
  docker build --output "type=local,dest=pkg" .
  mv pkg/Cargo.lock Cargo.lock
  ls -l pkg
fi
