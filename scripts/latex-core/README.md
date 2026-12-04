# Verify the Rust LaTeX core

Run the Rust checks and the parity check from the repository root. Turbo
builds the Node-API addon and the browser module first, and skips what hasn't
changed.

```sh
bunx turbo run format:check lint test --filter=rust-workspace
bunx turbo run latex-core:parity
```

The Cargo commands still work on their own, for example
`cargo test --locked --workspace --release`. The parity check loads Cargo's
debug `cdylib` (`target/debug/libtexfolia_node.so` on Linux) in place; set
`TEXFOLIA_NATIVE_ADDON` to load another build.

The parity check compares complete diagnostic objects against `@texfolia/lint`.
It covers syntax, suppressions, ellipses, math operators, and nonbreaking
spaces, and, with `TEXFOLIA_WASM_DIR` set, `texfolia.toml` results from the
Node-API addon and WebAssembly. It runs the original lint with the remaining
rules turned off. Paragraph recovery has its own Rust tests.

To include the NAT-533 corpus, set `TEXFOLIA_BENCH_CORPUS` to the directory that
contains the eight arXiv source archives after extraction and the three
tex-fmt thesis sources. The check reads every `.tex` file under that directory.

- arXiv e-print IDs are `2108.07258`, `2005.14165`, `2303.08774`, `2307.09288`,
  `1706.03762`, `2203.02155`, `2112.10752`, and `2302.13971`. Each source archive
  is available at `https://arxiv.org/e-print/<id>`.
- The tex-fmt v0.5.7 sources are in `tests/phd_dissertation/source`,
  `tests/masters_dissertation/source`, and `tests/higher_categories_thesis/source`.
  The two checked-in preamble excerpts come from William George Underwood's
  theses in that repository. [tex-fmt v0.5.7 fixtures](https://github.com/WGUNDERWOOD/tex-fmt/tree/v0.5.7/tests), [MIT license](fixtures/LICENSE)

Build the browser module and run the Chromium benchmark with the Playwright
browser installed. `texfolia_wasm#bindings` writes the module to
`target/texfolia-wasm`.

```sh
cargo install --locked wasm-bindgen-cli --version 0.2.121
bun run --cwd apps/web playwright install chromium
bunx turbo run latex-core:bench
```

The benchmark checks diagnostics after each edit and after each reversal. CI
limits the median full-parse time to 35 ms and both edit medians to 2 ms and a
quarter of the full-parse time. It also limits each edit to 5,000 scanned UTF-16
units.

## Bindings

In Rust, pass UTF-8 bytes to `Document::new` to retain parser events. Use
`Document::for_lint` to retain only diagnostic data. Both also accept UTF-16
units. Diagnostic columns always count UTF-16 units.

The Node-API addon and the generated browser module export `LatexDocument`. Pass
a `Uint16Array` to the constructor, then call `replace(from, to, units)` for edits
in UTF-16 offsets. Read `diagnostics(rules, path)` or
`syntaxDiagnostics(rules, path)` after an edit. The browser module accepts a JSON
string for `rules` and returns a JSON string. Call `free()` on the browser
document when closing it.

Both export `parseConfig(text, path)`, which reads a `texfolia.toml` with
`texfolia_core::config::check_config`; the browser module returns JSON. The
browser crate's default `config` feature includes it.
