#!/usr/bin/env bash
# Prints the tag of the TeX Live base image: the TeX Live release year and a
# hash of everything the texlive-production stage reads, so the tag changes
# exactly when the stage would build something different.
set -euo pipefail
cd "$(dirname "$0")/.."

stage=$(awk '/^FROM / { inside = /AS texlive-production$/ } inside' Dockerfile)
year=$(sed -n 's|.*/texlive/\([0-9]\{4\}\)/.*|\1|p' <<<"$stage" | head -n 1)
if [ -z "$year" ]; then
	echo "no texlive-production stage with a TeX Live release in Dockerfile" >&2
	exit 1
fi

hash=$({
	printf '%s\n' "$stage"
	# The log parser's fixtures (testdata/latexlog) aren't in the image.
	find texlive.profile testdata -type f -not -path 'testdata/latexlog/*' -print0 | LC_ALL=C sort -z | xargs -0 sha256sum
} | sha256sum | cut -c 1-12)
echo "$year-$hash"
