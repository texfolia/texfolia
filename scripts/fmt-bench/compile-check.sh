#!/bin/sh
# NAT-598: check that formatting doesn't change a document's output.
#
# Copies PROJECT three times (original, tex-fmt, texfolia), runs each
# binary's `texfolia fmt` over its copy with the default settings (every
# .tex, .bib, .sty and .cls file, wrapping at 80), compiles each copy with
# latexmk in a TeX Live image, renders every page with Ghostscript, and
# compares the page images. Prints one line: pages, and pages that differ
# from the original for each formatter.
#
# usage: compile-check.sh BASELINE_BINARY NEW_BINARY PROJECT MAIN.tex OUT
# BASELINE_BINARY is `texfolia` built from a commit before NAT-598 (tex-fmt).
# LATEXMK_ENGINE=-lualatex for fontspec documents. TEXLIVE_IMAGE defaults to
# texlive/texlive:latest-medium; the arXiv papers need a full TeX Live, such as
# the compiler's ghcr.io/texfolia/texfolia-texlive image.
set -eu
base=$(realpath "$1")
new=$(realpath "$2")
project=$3
main=$4
out=$5
image=${TEXLIVE_IMAGE:-texlive/texlive:latest-medium}
engine=${LATEXMK_ENGINE:--pdf}

rm -rf "$out"
mkdir -p "$out"
: >"$out/texfolia.toml"
for variant in original tex-fmt texfolia; do
  cp -r "$project" "$out/$variant"
  case $variant in
  tex-fmt) "$base" fmt --no-cache --quiet --config "$out/texfolia.toml" "$out/$variant" || true ;;
  texfolia) "$new" fmt --no-cache --quiet --config "$out/texfolia.toml" "$out/$variant" || true ;;
  esac
  docker run --rm --network none --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -e SOURCE_DATE_EPOCH=0 -e FORCE_SOURCE_DATE=1 \
    -v "$(realpath "$out/$variant"):/w" -w /w --entrypoint sh "$image" -c "
      latexmk $engine -interaction=nonstopmode -f '$main' >latexmk.log 2>&1 || true
      gs -q -dNOPAUSE -dBATCH -sDEVICE=png16m -r60 -sOutputFile=page-%04d.png '${main%.tex}.pdf' >/dev/null 2>&1 || true"
  (cd "$out/$variant" && sha256sum page-*.png 2>/dev/null || true) >"$out/$variant.sums"
done

pages=$(wc -l <"$out/original.sums")
texfmt=$(diff "$out/original.sums" "$out/tex-fmt.sums" | grep -c '^<' || true)
texfolia=$(diff "$out/original.sums" "$out/texfolia.sums" | grep -c '^<' || true)
echo "$project pages=$pages tex-fmt-changed-pages=$texfmt texfolia-changed-pages=$texfolia"
