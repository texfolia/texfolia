# Formatter benchmarks and checks (NAT-598)

Texfolia formats LaTeX with its own formatter, `texfolia_core::format`, in
the `texfolia` command, the language server, `@texfolia/fmt` and the web
editor. It replaced upstream [tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt)
v0.5.7 once it passed this gate:

- faster at p50 and p95 on every tested file, in every size bucket and every
  runtime (cold CLI, warm in-process, WebAssembly in Bun and Node), with no
  large-file regression;
- every `[fmt]` setting tex-fmt has, with output that matches tex-fmt's where
  tex-fmt doesn't change the rendered document;
- idempotent, whitespace-only, and no rendered page changed on real documents.

tex-fmt stays here as the baseline: this directory is a separate Cargo
workspace, so tex-fmt and its dependencies never build with, or ship in, the
crates under `crates/`.

| Path                      | What it does                                                                 |
| ------------------------- | ---------------------------------------------------------------------------- |
| `src/bin/compare.rs`      | Formats files with both; reports differences, idempotence, whitespace-only   |
| `src/bin/bench.rs`        | Warm, in-process p50/p95 of both after each edit                             |
| `src/bin/once.rs`         | Formats files repeatedly with Texfolia only, for profilers (callgrind)       |
| `wasm-bench.ts`           | The web editor's work in WebAssembly, Bun or Node                            |
| `cli-bench.sh`            | Cold `texfolia fmt` end to end, a new process per run (hyperfine)            |
| `compile-check.sh`        | Formats a project with each, compiles all three copies, compares page images |
| `summarize.ts`            | Per-bucket wins and speedups from the benchmarks' output                     |
| `tex-fmt-wasm/Dockerfile` | Builds the tex-fmt WebAssembly baseline that `@texfolia/fmt` used to ship    |

RESULTS

## Reproduce

The corpus is the NAT-533 one: the eight arXiv e-prints listed in
`scripts/latex-core/README.md` (sources at `https://arxiv.org/e-print/<id>`)
and tex-fmt v0.5.7's `tests/*/source` files, 177 `.tex` files from 178 B to
730 KB. On NixOS, wrap Cargo commands in
`nix shell nixpkgs#cargo nixpkgs#rustc nixpkgs#gcc nixpkgs#lld -c …`.

```sh
cargo build --release --manifest-path scripts/fmt-bench/Cargo.toml
B=scripts/fmt-bench/target/release

# Output against tex-fmt; key=value pairs are [fmt] settings for both.
$B/compare --out /tmp/fmt-compare $(find "$CORPUS" -name '*.tex')
$B/compare format-tables=true wraplen=40 $(find "$CORPUS" -name '*.tex')

# Warm, in-process. --formatted formats each file with tex-fmt first.
$B/bench --iterations 200 [--formatted] FILE... > native.tsv

# WebAssembly: the tex-fmt baseline and Texfolia's module.
docker build -f scripts/fmt-bench/tex-fmt-wasm/Dockerfile \
  --output type=local,dest=/tmp/tex-fmt-wasm scripts/fmt-bench/tex-fmt-wasm
bun run turbo run bindings --filter=texfolia_fmt_wasm
bun scripts/fmt-bench/wasm-bench.ts --tex-fmt /tmp/tex-fmt-wasm FILE... > bun.tsv
node --experimental-strip-types scripts/fmt-bench/wasm-bench.ts \
  --tex-fmt /tmp/tex-fmt-wasm FILE... > node.tsv

# Cold CLI: `texfolia` built from a commit before NAT-598, and this one.
cargo build --release -p texfolia_cli
scripts/fmt-bench/cli-bench.sh "$BASELINE"/texfolia target/release/texfolia FILE... > cli.tsv

bun scripts/fmt-bench/summarize.ts native.tsv bun.tsv node.tsv cli.tsv

# Compile check (Docker). LATEXMK_ENGINE=-lualatex for fontspec documents.
TEXLIVE_IMAGE=ghcr.io/texfolia/texfolia-texlive:2025-bcac44bb6397 \
  scripts/fmt-bench/compile-check.sh "$BASELINE"/texfolia target/release/texfolia \
  PROJECT_DIR main.tex /tmp/compile-check
```

The formatter's own tests (`cargo test -p texfolia_core --test format`) check
tex-fmt's test files, the reviewed differences in `tests/format/cases`,
idempotence and whitespace-only edits under every option combination, and
random input; `TEXFOLIA_FUZZ_ROUNDS=300000` runs a longer fuzz locally.
