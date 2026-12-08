#!/bin/sh
# NAT-598: cold `texfolia fmt` end to end, tex-fmt against the Texfolia
# formatter. Each run is a new process: start-up, config, read, format,
# compare. hyperfine runs both binaries on each file, alternating, and this
# prints p50 and p95 in milliseconds.
#
# usage: cli-bench.sh BASELINE_BINARY NEW_BINARY FILE...
# BASELINE_BINARY is `texfolia` built from a commit before NAT-598 (tex-fmt).
# Set RUNS (default 200) to change the sample size.
set -eu
base=$(realpath "$1")
new=$(realpath "$2")
shift 2
runs=${RUNS:-200}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# The same, empty settings for both, so neither looks for a texfolia.toml.
: >"$work/texfolia.toml"
echo "file	bytes	formatter	p50_ms	p95_ms"
for file in "$@"; do
  bytes=$(wc -c <"$file")
  hyperfine --style none -N --warmup 10 --runs "$runs" --ignore-failure \
    --export-json "$work/run.json" \
    -n tex-fmt "$base fmt --check --no-cache --quiet --config $work/texfolia.toml $file" \
    -n texfolia "$new fmt --check --no-cache --quiet --config $work/texfolia.toml $file" \
    >/dev/null 2>&1
  bun -e '
    const { results } = JSON.parse(await Bun.file(process.argv[1]).text());
    for (const { command, times } of results) {
      times.sort((a, b) => a - b);
      const at = (p) => (times[Math.round((times.length - 1) * p)] * 1e3).toFixed(3);
      console.log([process.argv[2], process.argv[3], command, at(0.5), at(0.95)].join("\t"));
    }
  ' "$work/run.json" "$file" "$bytes"
done
