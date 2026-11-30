#!/usr/bin/env bash
# Compiles the hand-made documents in test/fixtures with the TeX Live image's
# TeX Live and records what the official `synctex` command line tool answers,
# so the tests can compare against it without TeX or Docker.
#
# For every document and engine, the fixture's generated/ folder gets:
#   <engine>.synctex.gz   the engine's SyncTeX output
#   <engine>.view.tsv     `synctex view` for every line of every source file:
#                         file, line, page, h, v, W, H (one row per box)
#   <engine>.edit.tsv     `synctex edit` at a grid of points on every page and
#                         at the middle of every box from view:
#                         page, x, y, file, line
#
# Documents compile in /tmp/texfolia-fixture/source, like the compiler's
# working folder, so recorded paths look like the ones Texfolia sees.
#
#   bash scripts/generate-fixtures.sh [image]
set -euo pipefail

cd "$(dirname "$0")/.."
# The public TeX Live base the compiler image is built on, at the tag CI uses.
image="${1:-ghcr.io/texfolia/texfolia-texlive:$(../../apps/compiler/scripts/texlive-base-tag.sh)}"

docker run --rm --network none -u "$(id -u):$(id -g)" -e HOME=/tmp/home \
  -v "$PWD/test/fixtures:/fixtures" --entrypoint bash "$image" -c '
set -eu
mkdir -p "$HOME"
work=/tmp/texfolia-fixture/source
for doc in /fixtures/*/; do
  doc=${doc%/}
  rm -rf "$doc/generated" && mkdir "$doc/generated"
  for engine in pdflatex xelatex lualatex; do
    case $engine in pdflatex) flag=-pdf ;; xelatex) flag=-pdfxe ;; lualatex) flag=-pdflua ;; esac
    rm -rf "$work" && mkdir -p "$work" && cp -r "$doc"/. "$work" && rm -rf "$work/generated"
    (cd "$work" && latexmk -norc -silent -interaction=nonstopmode -synctex=1 "$flag" ./main.tex >/dev/null 2>&1) || true
    out=$doc/generated/$engine
    cp "$work/main.synctex.gz" "$out.synctex.gz"
    cd "$work"
    # Forward search for every line of every source file.
    : > "$out.view.tsv"
    find . -name "*.tex" | sed "s|^\./||" | sort | while read -r file; do
      lines=$(wc -l < "$file")
      for line in $(seq 1 "$lines"); do
        synctex view -i "$line:0:$work/./$file" -o main.pdf 2>/dev/null |
          awk -v f="$file" -v l="$line" -F: "
            /^Page:/ { p = \$2 } /^h:/ { h = \$2 } /^v:/ { v = \$2 }
            /^W:/ { w = \$2 } /^H:/ { print f \"\t\" l \"\t\" p \"\t\" h \"\t\" v \"\t\" w \"\t\" \$2 }"
      done
    done >> "$out.view.tsv"
    # Inverse search at a grid of points and at the middle of every box.
    pages=$(zcat main.synctex.gz | grep -c "^{")
    {
      for page in $(seq 1 "$pages"); do
        for y in $(seq 36 36 756); do for x in $(seq 36 36 576); do echo "$page $x $y"; done; done
      done
      awk -F"\t" "{ printf \"%s %.3f %.3f\n\", \$3, \$4 + \$6 / 2, \$5 - \$7 / 2 }" "$out.view.tsv"
    } | sort -u | while read -r page x y; do
      synctex edit -o "$page:$x:$y:main.pdf" 2>/dev/null |
        awk -v p="$page" -v x="$x" -v y="$y" -F: "
          /^Input:/ { sub(/^Input:/, \"\"); i = \$0 }
          /^Line:/ { sub(\".*/source/\\\\./\", \"\", i); print p \"\t\" x \"\t\" y \"\t\" i \"\t\" \$2 }"
    done > "$out.edit.tsv"
    cd /
  done
done
'
