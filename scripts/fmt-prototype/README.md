# Native formatter prototype (NAT-585)

Can a first-party Rust formatter that reuses the document Texfolia has
already parsed beat the upstream [tex-fmt](https://github.com/WGUNDERWOOD/tex-fmt)
v0.5.7 integration? This directory holds the benchmarks and the compile check;
the prototype itself is `crates/texfolia_core/src/format.rs`.

Nothing here is in a release build. The prototype sits behind the
`format-prototype` Cargo feature, which no release build enables:

| Crate           | With the feature                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| `texfolia_core` | `texfolia_core::format`: `Document::format_edits` and `format`                                                       |
| `texfolia_lsp`  | `TEXFOLIA_FORMATTER=prototype` answers `textDocument/formatting` from the open document's parse, as whitespace edits |
| `texfolia_cli`  | `TEXFOLIA_FORMATTER=prototype texfolia fmt` uses the prototype                                                       |
| `texfolia_wasm` | `LatexDocument.formatEdits(tabsize, tabs)` on a `forAnalysis` document                                               |

## What the prototype does

Indentation and whitespace only: the scope of tex-fmt with `wrap = false` and
`format-tables = false`. It follows tex-fmt's rules so tex-fmt's output is the
baseline, but works from the scanner's events instead of regexes:

- Indents by environments (lists by two levels, `\item` lines one back) and by
  `{` `(` `[` brackets, as tex-fmt does.
- Moves `\begin`, `\end`, `\item` and sectioning commands onto their own line.
- Expands tabs between tokens, removes trailing whitespace, collapses blank
  lines, and ends the file with one line break.
- Supports `tabsize`, `tabchar`, `lists`, `verbatims` and `no-indent-envs`.
- Returns edits that replace only spaces, tabs and line breaks, so the
  editor can apply them without diffing.

It doesn't copy tex-fmt code. The upstream test files it runs against are
under `crates/texfolia_core/tests/format/upstream` with tex-fmt's MIT license.

### Intentional differences from tex-fmt

On 177 files (3.5 MB, the NAT-533 corpus below) the prototype's output is
byte-identical to tex-fmt's on 158. The other 19 differ only in these ways:

1. **No line break where it would add a space** (8 files). tex-fmt splits
   `\textbf{\begin{tabular}…\end{tabular}}` or `\makebox{\begin{tabular}` onto
   new lines, which inserts a space token. The prototype only splits where
   whitespace is already there, in math mode, after a control word, or
   around commands that end the paragraph (`\item`, sectioning, list and
   display-math environments, `center`, …). The compile check shows tex-fmt's
   splits change rendered output; see below.
2. **Whitespace-only lines count as blank** (8 files). tex-fmt keeps runs of
   lines holding only spaces and removes them on a second run, so it isn't
   idempotent on these files. The prototype collapses them the first time.
3. **One blank line at the start of a file, not two** (4 files).
4. **Comments keep their tabs** (1 file). tex-fmt expands tabs everywhere,
   including comments and verbatim environments; the prototype leaves both.

Also by design, though no corpus file shows it: verbatim environments and
`% tex-fmt: off` blocks keep trailing whitespace, a control space at the end
of a line (`\ `) is kept, CRLF line endings are kept, and `\verb|{|` doesn't
change indentation.

On tex-fmt's own 27 test sources, 25 match its output exactly (the 11 files
under `tests/format/upstream` are checked in CI); the other two are a thesis
with difference 1 and `environment_lines.tex`, which tests splitting
environments that share a line without whitespace (difference 1 again; the
prototype's output is in `tests/format/cases`).

Shared quirks kept for parity: an unmatched `\left\{ … \right.` leaves the
following lines indented, and `(`/`[` in prose indent until they close.

### Correctness checks

`cargo test -p texfolia_core --test format` (part of the normal
`cargo test --workspace`) checks every fixture for: tex-fmt's expected output
or a reviewed expected output, idempotence, whitespace-only changes, the same
result from UTF-16 units as from UTF-8, edits after 40 random incremental
edits equal to a fresh parse's, and sorted, disjoint edits.

`compile-check.sh` formats a whole project with each formatter, compiles the
original and both copies with latexmk in the TeX Live image, renders every
page with Ghostscript, and compares page images.

16 documents, 1,181 pages: the three tex-fmt theses, five small tex-fmt
test documents, and the eight arXiv papers (TeX Live 2025, pdfLaTeX; the
higher-categories thesis with LuaLaTeX).

| Document                                 | Pages | Pages changed by tex-fmt | by the prototype |
| ---------------------------------------- | ----- | ------------------------ | ---------------- |
| higher_categories_thesis (tex-fmt tests) | 209   | 2                        | 0                |
| 2303.08774 (GPT-4 technical report)      | 100   | 1                        | 0                |
| 2307.09288 (Llama 2)                     | 77    | 1                        | 0                |
| 13 others                                | 795   | 0                        | 0                |

Every tex-fmt change comes from difference 1: a line break inside
`\makebox[0pt]{\begin{tabular}…`, `\textbf{\begin{tabular}…\end{tabular}}`
or `\adjustbox{…}{\begin{tikzcd}` adds a space that widens table columns
(`pdftotext` shows the shifted header of GPT-4's contamination table, page 31,
and of Llama 2's descriptor table, page 21) or shifts a diagram by a space.

## Performance

Measured on an Intel i7-11800H, Linux, Rust 1.95 release builds (LTO). Every
run alternates typing a character at a pseudo-random line start and deleting
it, and formats after each edit. p50 / p95 in milliseconds over 300 edits
(native) or 200 edits (WebAssembly). "Unformatted" is the source as
published; "formatted" was formatted with tex-fmt first, the usual editor
case. The 713 KB thesis is `phd_dissertation.tex` from tex-fmt's tests.

The baseline is tex-fmt with `wrap = false` and `format-tables = false`, the
prototype's scope. tex-fmt's defaults wrap lines, which the prototype doesn't
do, so they appear only as context.

### Language server, warm (native)

`texfmt` is today's request handler: UTF-16 to a string, tex-fmt, compare.
`proto-warm` formats the document the server already parsed and returns LSP
edits. `proto-reparse` parses from scratch first.

| File          | `texfmt`      | `proto-warm`  | `proto-reparse` | `edit-lint`   | `edit-events` |
| ------------- | ------------- | ------------- | --------------- | ------------- | ------------- |
| 4 KB          | 0.023 / 0.031 | 0.007 / 0.009 | 0.039 / 0.051   | 0.014 / 0.030 | 0.012 / 0.028 |
| 17 KB         | 0.080 / 0.107 | 0.033 / 0.041 | 0.188 / 0.385   | 0.016 / 0.042 | 0.014 / 0.036 |
| 42 KB         | 0.291 / 0.544 | 0.131 / 0.236 | 0.700 / 1.137   | 0.023 / 0.040 | 0.019 / 0.034 |
| 113 KB        | 0.676 / 1.145 | 0.294 / 0.576 | 1.769 / 2.405   | 0.027 / 0.049 | 0.021 / 0.040 |
| 713 KB thesis | 8.46 / 9.99   | 4.09 / 4.77   | 18.8 / 21.3     | 0.136 / 0.403 | 0.106 / 0.295 |

Formatted input. On unformatted input `proto-warm` is 0.008 / 0.037 / 0.146
/ 0.337 / 5.63 ms at p50 against tex-fmt's 0.025 / 0.084 / 0.303 / 0.798 /
8.38 ms. tex-fmt's defaults (which wrap) take 0.065–9.4 ms.

Reading the parsed events alone takes 0.46 ms on the thesis, so most of
`proto-warm` is the prototype's own per-line work, which isn't tuned.

Keeping parser events (which the prototype needs) doesn't slow the
incremental reparse after an edit: `edit-events` vs `edit-lint` above.

### Web editor, warm (WebAssembly)

`texfmt` is the format worker: `formatLatex` from `@texfolia/fmt`, then
`formatChanges` diffs the output into editor changes. `proto-warm` calls
`formatEdits` on a `forAnalysis` document (the analysis worker already keeps
one per open file) and decodes the edits.

Formatted input:

| File          | Bun `texfmt`  | Bun `proto-warm` | Node `texfmt` | Node `proto-warm` |
| ------------- | ------------- | ---------------- | ------------- | ----------------- |
| 4 KB          | 0.079 / 0.133 | 0.030 / 0.057    | 0.094 / 0.172 | 0.032 / 0.080     |
| 17 KB         | 0.237 / 0.324 | 0.110 / 0.147    | 0.265 / 0.432 | 0.103 / 0.155     |
| 42 KB         | 0.641 / 0.895 | 0.331 / 0.583    | 0.726 / 1.130 | 0.304 / 0.581     |
| 113 KB        | 1.62 / 2.06   | 0.750 / 1.12     | 1.69 / 2.07   | 0.621 / 0.798     |
| 713 KB thesis | 17.6 / 20.6   | 8.10 / 9.44      | 17.4 / 19.5   | 7.63 / 8.05       |

Unformatted input widens the gap to 3–5x (113 KB: Bun 3.04 vs 0.81 ms, Node
3.85 vs 0.83 ms), because `formatChanges` has more to diff.

With the editor's default settings (`wrap: true`), the first format of a
document that isn't wrapped yet is much slower, and almost all of it is the
JavaScript diff, not tex-fmt:

| File   | Bun, whole format | Bun, `formatLatex` only | Node, whole format |
| ------ | ----------------- | ----------------------- | ------------------ |
| 17 KB  | 30.2              | 0.80                    | 24.6               |
| 42 KB  | 59.1              | 1.43                    | 42.7               |
| 113 KB | 256               | 5.04                    | 403                |

Once the document is wrapped, the same 113 KB file takes 1.8 ms.

### CLI, cold

`texfolia fmt --check --no-cache` in a new process each run (hyperfine, 100
runs), same binary, `TEXFOLIA_FORMATTER` choosing the formatter.

| File          | tex-fmt     | prototype   |
| ------------- | ----------- | ----------- |
| 4 KB          | 2.25 / 2.49 | 1.52 / 1.64 |
| 17 KB         | 2.34 / 2.56 | 1.75 / 1.91 |
| 42 KB         | 2.35 / 2.54 | 2.43 / 2.59 |
| 113 KB        | 3.15 / 3.32 | 3.67 / 3.86 |
| 713 KB thesis | 10.2 / 10.5 | 23.1 / 24.1 |

tex-fmt spends about 0.7 ms building its regexes in every process, so the
prototype wins on small files. On large ones it loses: the Texfolia scanner
runs every lint rule while it parses, and that parse alone costs more than
tex-fmt's whole pipeline (`proto-reparse` above).

### WebAssembly size

| Module                                       | Raw          | gzip        | Brotli      |
| -------------------------------------------- | ------------ | ----------- | ----------- |
| `texfolia_wasm` today (lint, analysis)       | 546 KB       | 194 KB      | 155 KB      |
| with the prototype                           | 560 KB       | 200 KB      | 159 KB      |
| **added by the prototype**                   | **+13.6 KB** | **+5.8 KB** | **+4.5 KB** |
| `@texfolia/fmt` (tex-fmt), loaded separately | 1,534 KB     | 517 KB      | 367 KB      |

## Findings

- **Reusing the parse is faster, but only by milliseconds.** Warm, on
  formatted documents, the prototype is 2.1–3.3x faster than tex-fmt natively
  and 1.9–2.9x in WebAssembly. That saves at most 0.4 ms natively and 1 ms in
  WebAssembly on documents up to 113 KB, and 4–10 ms on the 713 KB thesis.
- **Without a parse to reuse, it is slower.** A fresh parse plus formatting
  costs 1.7–2.6x tex-fmt's whole run, because the scanner also lints. The cold CLI is faster
  only below about 40 KB.
- **The prototype does less than the editor asks for.** The editor wraps
  lines by default; the prototype doesn't wrap or align tables. Replacing
  tex-fmt would mean writing the wrapping logic, which is most of tex-fmt's
  complexity, plus a lint-free scan for the CLI.
- **The biggest latency is Texfolia's, not tex-fmt's.** The editor's
  `formatChanges` diff takes 30–400 ms the first time a document is wrapped;
  tex-fmt itself takes 1–5 ms of that.
- **The prototype's output is safer.** It is idempotent and whitespace-only
  on every file and changed no rendered page. tex-fmt isn't idempotent on 8 of
  177 files and changed 4 pages in 3 of 16 documents by splitting lines where
  that adds a space.
- **Size would drop in the browser.** The prototype adds 4.5 KB Brotli to the
  core module, against 367 KB Brotli for the tex-fmt module it could replace.

Recommendation: keep upstream tex-fmt, and contribute a targeted fix upstream
for the line splitting that changes output (with the GPT-4, Llama 2 and
thesis cases as tests) and for whitespace-only blank lines. Separately, make
`formatChanges` cheaper in Texfolia. Don't scope a first-party formatter now:
the speedup is too small to matter, and matching the editor's default needs
wrapping. Revisit it if dropping the tex-fmt module from the browser becomes
a goal (NAT-583), since the size saving is the one large win.

## Reproduce

The corpus isn't committed. It is the NAT-533 corpus: the eight arXiv e-prints
listed in `scripts/latex-core/README.md` (sources at
`https://arxiv.org/e-print/<id>`) and tex-fmt v0.5.7's `tests/*/source`
files. With NixOS, wrap Cargo commands in
`nix shell nixpkgs#cargo nixpkgs#rustc nixpkgs#gcc nixpkgs#lld -c …`.

```sh
# Output comparison with tex-fmt (writes both outputs for diff -ru).
cargo run --release -p texfolia_lsp --features format-prototype \
  --example fmt_compare -- --out /tmp/fmt-compare $(find "$CORPUS" -name '*.tex')

# Warm language-server latency; add --formatted for formatted input.
cargo run --release -p texfolia_lsp --features format-prototype \
  --example fmt_bench -- --iterations 300 FILE...

# Web editor latency in WebAssembly (Bun, or Node 24 with the same arguments).
cargo build --locked -p texfolia_wasm --profile wasm \
  --target wasm32-unknown-unknown --features format-prototype
wasm-bindgen --target web --out-dir /tmp/proto-wasm \
  target/wasm32-unknown-unknown/wasm/texfolia_wasm.wasm
bun scripts/fmt-prototype/wasm-bench.ts /tmp/proto-wasm --iterations 200 FILE...

# Cold CLI (needs hyperfine).
cargo build --release -p texfolia_cli --features format-prototype
scripts/fmt-prototype/cli-bench.sh target/release/texfolia FILE...

# Compile check (Docker). LATEXMK_ENGINE=-lualatex for fontspec documents;
# TEXLIVE_IMAGE defaults to texlive/texlive:latest-medium.
cargo build --release -p texfolia_lsp --features format-prototype --example fmt_compare
scripts/fmt-prototype/compile-check.sh target/release/examples/fmt_compare \
  PROJECT_DIR main.tex /tmp/compile-check
```
