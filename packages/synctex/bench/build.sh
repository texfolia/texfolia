#!/usr/bin/env bash
# Generates the benchmark thesis and compiles it with pdfLaTeX in Texfolia's
# compiler image, leaving bench/.cache/thesis/main.synctex.gz.
#
#   bash bench/build.sh [image]
set -euo pipefail

cd "$(dirname "$0")"
image="${1:-texfolia-compiler:latest}"
bun thesis.ts >/dev/null
docker run --rm --network none -u "$(id -u):$(id -g)" -e HOME=/tmp/home \
  -v "$PWD/.cache/thesis:/tmp/texfolia-bench/source" -w /tmp/texfolia-bench/source \
  --entrypoint latexmk "$image" -norc -pdf -silent -interaction=nonstopmode \
  -synctex=1 main.tex >/dev/null
ls -l .cache/thesis/main.pdf .cache/thesis/main.synctex.gz
