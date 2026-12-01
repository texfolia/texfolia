#!/usr/bin/env bash
# Compiles the generated benchmark documents (bun bench/documents.ts) with the
# compiler image's TeX Live, the way apps/compiler runs latexmk, and saves
# gzipped transcripts in bench/transcripts/<document>/:
#
#   <engine>.log          main.log with max_print_line=10000, as the compiler
#                         writes it
#   <engine>.console.log  latexmk's stdout and stderr from the same run, which
#                         the compiler puts before main.log (with BibTeX or
#                         Biber output)
#   <engine>.wrapped.log  main.log with TeX's default wrapping (79 columns, or
#                         80 for some LuaTeX lines)
#
#   bash bench/generate-transcripts.sh [image]
set -euo pipefail

cd "$(dirname "$0")"
image="${1:-texfolia-compiler:latest}"
mkdir -p transcripts

compile() {
  local doc=$1 engine=$2
  docker run --rm --network none -u "$(id -u):$(id -g)" -e HOME=/tmp/home \
    -v "$PWD/documents/$doc:/src:ro" -v "$PWD/transcripts/$doc:/out" \
    -e engine="$engine" --entrypoint bash "$image" -c '
set -eu
mkdir -p "$HOME"
case $engine in pdflatex) flag=-pdf ;; xelatex) flag=-pdfxe ;; lualatex) flag=-pdflua ;; esac
# run <max_print_line> <log name>
run() {
  rm -rf /tmp/run && cp -r /src /tmp/run && mkdir /tmp/run/out
  cd /tmp/run
  max_print_line=$1 latexmk -norc "$flag" -silent -interaction=nonstopmode \
    -file-line-error -synctex=1 -no-shell-escape -outdir=/tmp/run/out ./main.tex \
    >/tmp/stdout 2>/tmp/stderr || true
  cp out/main.log "/out/$2.log"
  cd /
}
run 79 "$engine.wrapped"
run 10000 "$engine"
# The compiler trims each part and joins them with a newline.
{ sed -e "\$a\\" /tmp/stdout; cat /tmp/stderr; } > "/out/$engine.console.log"
'
  gzip -9nf "transcripts/$doc/$engine.log" "transcripts/$doc/$engine.wrapped.log" \
    "transcripts/$doc/$engine.console.log"
  echo "compiled $doc with $engine"
}
export -f compile
export image

jobs=()
for doc in documents/${ONLY:-*}/; do
  doc=$(basename "$doc")
  rm -rf "transcripts/$doc" && mkdir -p "transcripts/$doc"
  for engine in pdflatex xelatex lualatex; do jobs+=("$doc $engine"); done
done
printf '%s\n' "${jobs[@]}" | xargs -P "${JOBS:-$(nproc)}" -L 1 bash -c 'compile "$0" "$1"'
