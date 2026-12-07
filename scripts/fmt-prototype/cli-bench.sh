#!/bin/sh
# NAT-585: cold `texfolia fmt` end to end, tex-fmt vs the prototype.
#
# Runs `texfolia fmt --check --no-cache` on each file with hyperfine: a new
# process each run (start-up, config, read, parse, format, compare). Both
# formatters use the same binary and `[fmt] wrap = false, format-tables =
# false`; TEXFOLIA_FORMATTER=prototype picks the prototype. Prints p50 and
# p95 in milliseconds.
#
# usage: cli-bench.sh TEXFOLIA_BINARY FILE...
# The binary must be built with `--features format-prototype`.
set -eu
bin=$(realpath "$1")
shift
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
printf '[fmt]\nwrap = false\nformat-tables = false\n' >"$work/texfolia.toml"
echo "file	KB	formatter	p50_ms	p95_ms"
for file in "$@"; do
  kb=$(( $(wc -c <"$file") / 1024 ))
  for formatter in texfmt prototype; do
    hyperfine --style none --shell=none --warmup 5 --runs 100 --ignore-failure \
      --export-json "$work/run.json" \
      "env TEXFOLIA_FORMATTER=$formatter $bin fmt --check --no-cache --quiet --config $work/texfolia.toml $file" \
      >/dev/null 2>&1
    bun -e '
      const [{ times }] = JSON.parse(await Bun.file(process.argv[1]).text()).results;
      times.sort((a, b) => a - b);
      const at = (p) => (times[Math.round((times.length - 1) * p)] * 1e3).toFixed(2);
      console.log([process.argv[2], process.argv[3], process.argv[4], at(0.5), at(0.95)].join("\t"));
    ' "$work/run.json" "$file" "$kb" "$formatter"
  done
done
