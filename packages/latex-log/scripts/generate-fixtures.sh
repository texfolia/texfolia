#!/usr/bin/env bash
# Compiles the hand-made documents in test/fixtures with the compiler image's
# TeX Live and saves their transcripts in each fixture's transcripts/ folder.
# Every engine runs twice: with TeX's default 79-column wrapping and with
# max_print_line=10000, as Texfolia's compiler runs it. pdfLaTeX also runs once
# without -file-line-error. Never add logs from real users' documents: they
# contain document text.
#
#   bash scripts/generate-fixtures.sh [image]
set -euo pipefail

cd "$(dirname "$0")/.."
image="${1:-texfolia-compiler:latest}"

docker run --rm --network none -u "$(id -u):$(id -g)" -e HOME=/tmp/home \
  -v "$PWD/test/fixtures:/fixtures" --entrypoint bash "$image" -c '
set -eu
mkdir -p "$HOME"
# run <fixture> <log name> <max_print_line> <latexmk options...>
run() {
  doc=$1 name=$2 width=$3; shift 3
  rm -rf /tmp/run && cp -r "$doc" /tmp/run && rm -rf /tmp/run/transcripts
  (cd /tmp/run && max_print_line=$width latexmk -norc -f -interaction=nonstopmode "$@" main.tex >/dev/null 2>&1) || true
  cp /tmp/run/main.log "$doc/transcripts/$name.log"
  if [ -f /tmp/run/main.blg ] && [ "$width" = 79 ]; then cp /tmp/run/main.blg "$doc/transcripts/$name.blg"; fi
}
for doc in /fixtures/*/; do
  doc=${doc%/}
  rm -rf "$doc/transcripts" && mkdir "$doc/transcripts"
  for engine in pdflatex xelatex lualatex; do
    case $engine in pdflatex) flag=-pdf ;; xelatex) flag=-pdfxe ;; lualatex) flag=-pdflua ;; esac
    run "$doc" "$engine" 79 "$flag" -file-line-error
    run "$doc" "$engine.unwrapped" 10000 "$flag" -file-line-error
  done
  run "$doc" pdflatex.no-file-line-error 79 -pdf
  rm -f "$doc/transcripts/pdflatex.no-file-line-error.blg"
done
'
