#!/bin/sh
# NAT-585: check that formatting doesn't change a document's output.
#
# Copies PROJECT three times (original, tex-fmt, prototype), formats every
# .tex file in the copies with fmt_compare --apply, compiles each copy with
# latexmk in a TeX Live image, renders every page with Ghostscript, and
# compares the page images. Prints one line: pages, and pages that differ
# from the original for each formatter.
#
# usage: compile-check.sh FMT_COMPARE PROJECT MAIN.tex OUT
set -eu
bin=$(realpath "$1")
project=$2
main=$3
out=$4
image=${TEXLIVE_IMAGE:-texlive/texlive:latest-medium}
engine=${LATEXMK_ENGINE:--pdf}

rm -rf "$out"
mkdir -p "$out"
for variant in original texfmt proto; do
  cp -r "$project" "$out/$variant"
  if [ "$variant" != original ]; then
    find "$out/$variant" -name '*.tex' -exec "$bin" --apply "$variant" {} + >/dev/null
  fi
  docker run --rm --network none --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -e SOURCE_DATE_EPOCH=0 -e FORCE_SOURCE_DATE=1 \
    -v "$(realpath "$out/$variant"):/w" -w /w "$image" sh -c "
      latexmk $engine -interaction=nonstopmode -f '$main' >latexmk.log 2>&1 || true
      gs -q -dNOPAUSE -dBATCH -sDEVICE=png16m -r60 -sOutputFile=page-%04d.png '${main%.tex}.pdf' >/dev/null 2>&1 || true"
  (cd "$out/$variant" && sha256sum page-*.png 2>/dev/null || true) >"$out/$variant.sums"
done

pages=$(wc -l <"$out/original.sums")
texfmt=$(diff "$out/original.sums" "$out/texfmt.sums" | grep -c '^<' || true)
proto=$(diff "$out/original.sums" "$out/proto.sums" | grep -c '^<' || true)
echo "$project pages=$pages texfmt-changed-pages=$texfmt proto-changed-pages=$proto"
