#!/usr/bin/env bash
# Generates the benchmark documents and compiles each with pdfLaTeX, XeLaTeX
# and LuaLaTeX in the public TeX Live image, leaving
# bench/.cache/<size>/<engine>.synctex.gz for:
#
#   small   1 chapter, about 25 pages
#   large   12 chapters, about 300 pages
#   huge    120 chapters, about 3,000 pages
#
#   bash bench/build.sh [image]
set -euo pipefail

cd "$(dirname "$0")"
# The public TeX Live base the compiler image is built on, at the tag CI uses.
image="${1:-ghcr.io/texfolia/texfolia-texlive:$(../../../apps/compiler/scripts/texlive-base-tag.sh)}"

build() {
  local size=$1 chapters=$2 engine=$3 flag
  case $engine in pdflatex) flag=-pdf ;; xelatex) flag=-pdfxe ;; lualatex) flag=-pdflua ;; esac
  local work=.cache/work/$size-$engine
  bun thesis.ts "$work" "$chapters" >/dev/null
  # Documents compile in /tmp/bench/source, so recorded paths start there.
  docker run --rm --network none -u "$(id -u):$(id -g)" -e HOME=/tmp/home \
    -v "$PWD/$work:/tmp/bench/source" -w /tmp/bench/source \
    --entrypoint latexmk "$image" -norc "$flag" -silent -interaction=nonstopmode \
    -synctex=1 main.tex >/dev/null
  cp "$work/main.synctex.gz" ".cache/$size/$engine.synctex.gz"
  echo "$size/$engine: $(grep -c '^{' <(gzip -dc ".cache/$size/$engine.synctex.gz")) pages"
}

mkdir -p .cache/small .cache/large .cache/huge
pids=()
for engine in pdflatex xelatex lualatex; do
  for spec in small:1 large:12 huge:120; do
    build "${spec%%:*}" "${spec##*:}" "$engine" &
    pids+=($!)
  done
done
for pid in "${pids[@]}"; do wait "$pid"; done
rm -rf .cache/work
ls -l .cache/*/*.synctex.gz
