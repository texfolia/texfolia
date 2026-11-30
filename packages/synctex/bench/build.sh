#!/usr/bin/env bash
# Generates the benchmark thesis and compiles it with pdfLaTeX in Texfolia's
# TeX Live image, leaving bench/.cache/thesis/main.synctex.gz.
#
#   bash bench/build.sh [image]
set -euo pipefail

cd "$(dirname "$0")"
# The public TeX Live base the compiler image is built on, at the tag CI uses.
image="${1:-ghcr.io/texfolia/texfolia-texlive:$(../../../apps/compiler/scripts/texlive-base-tag.sh)}"
bun thesis.ts >/dev/null
docker run --rm --network none -u "$(id -u):$(id -g)" -e HOME=/tmp/home \
  -v "$PWD/.cache/thesis:/tmp/texfolia-bench/source" -w /tmp/texfolia-bench/source \
  --entrypoint latexmk "$image" -norc -pdf -silent -interaction=nonstopmode \
  -synctex=1 main.tex >/dev/null
ls -l .cache/thesis/main.pdf .cache/thesis/main.synctex.gz
