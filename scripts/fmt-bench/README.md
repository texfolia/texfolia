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

## Results

Measured on 2026-12-08 on an Intel i7-11800H, Linux, Rust 1.95 release builds
(LTO), Bun 1.4.4 and Node 24.22. Every benchmark ran on all 177 corpus files,
as written ("unformatted") and after tex-fmt formatted them ("formatted", the
usual case in an editor), with tex-fmt's defaults: `wrap = true`,
`wraplen = 80`. p50 and p95 per file; files under 20 KB get up to 20 times the
rounds, so microsecond timings have enough samples.

### The gate: faster on every file

| Runtime                                      | Input       | Files faster at p50 and p95 | Smallest p50 speedup | Smallest p95 speedup | Median p50 speedup by bucket (tiny / small / medium / large) |
| -------------------------------------------- | ----------- | --------------------------- | -------------------- | -------------------- | ------------------------------------------------------------ |
| Cold CLI (`texfolia fmt --check`, hyperfine) | unformatted | 177 / 177                   | 2.09×                | 2.09×                | 2.45 / 2.49 / 2.76 / 2.77                                    |
|                                              | formatted   | 177 / 177                   | 2.10×                | 2.05×                | 2.45 / 2.46 / 2.51 / 2.65                                    |
| Warm, in-process (language server)           | unformatted | 177 / 177                   | 1.81×                | 1.63×                | 3.16 / 3.12 / 2.73 / 3.07                                    |
|                                              | formatted   | 177 / 177                   | 2.04×                | 1.70×                | 3.88 / 3.30 / 3.10 / 2.93                                    |
| WebAssembly, Bun (web editor)                | unformatted | 177 / 177                   | 2.85×                | 1.40×                | 7.88 / 26.5 / 69.4 / 169                                     |
|                                              | formatted   | 177 / 177                   | 2.73×                | 2.25×                | 4.07 / 4.09 / 4.51 / 3.92                                    |
| WebAssembly, Node 24                         | unformatted | 177 / 177                   | 2.95×                | 2.95×                | 7.54 / 22.7 / 52.9 / 138                                     |
|                                              | formatted   | 177 / 177                   | 2.38×                | 1.30×                | 3.56 / 3.19 / 3.58 / 3.23                                    |

Buckets: tiny under 2 KB (78 files), small 2–20 KB (67), medium 20–100 KB (27),
large 100 KB and over (5). Sizes shift by a file or two for formatted input.

- The web editor baseline is what the format worker did before: tex-fmt's
  WebAssembly, then `formatChanges` diffing its output into editor changes.
  Texfolia returns the edits itself, so unformatted documents, where the diff
  was most of the time, gain the most (a 1 KB file took tex-fmt plus the diff
  14 ms; Texfolia 0.025 ms).
- The first full Node run of formatted input had 10 files of 15–40 KB with a
  slower or equal p50 or p95. Neither those files alone (Texfolia 3× faster at
  both) nor two more full runs (forward and reverse order, all 177 faster)
  reproduced it; the table shows the forward re-run.
- A small file's cold run is almost all process start-up now (0.6 ms). Before,
  every run also built tex-fmt's regexes and started rayon's thread pool,
  about 0.5 ms each; now one file formats on the calling thread, and several
  share `std::thread::scope` workers.

### Without parse state

The formatter needs no parse state: it reads the text once. The NAT-585
prototype formatted from the language server's already-parsed document; on the
same files (formatted input, `wrap = false`, the prototype's scope) this
formatter is faster than the prototype's warm path, and 4–6× faster than its
reparse:

| File   | prototype, warm (parse reused) | prototype, reparse | Texfolia |
| ------ | ------------------------------ | ------------------ | -------- |
| 16 KB  | 0.036                          | 0.204              | 0.0156   |
| 54 KB  | 0.172                          | 0.910              | 0.108    |
| 713 KB | 3.91                           | 17.0               | 2.93     |

### Output and safety

- tex-fmt's own tests (27 files, with their `tex-fmt.toml` settings): 25
  identical; the other 2 differ only where tex-fmt splits a line without
  whitespace. 23 of them are in the formatter's tests.
- The corpus: 156 of 177 files identical to tex-fmt with the defaults, 158 with
  `wrap = false`, 139 with `format-tables = true`, 157 with `tabsize = 4`, 134
  with `tabchar = "tab"`, 77 with `wraplen = 40`. Every difference is one of
  those in [What formatting changes](../../apps/docs/content/docs/developers/packages/fmt.md#differences-from-tex-fmt).
- Every output, under every setting above and every option combination in the
  tests, is idempotent and changes only whitespace (plus `% ` on wrapped comment
  lines); tex-fmt's isn't idempotent on 8 files (20 with `format-tables`).
- Compile check, with the defaults (so wrapping), formatting every `.tex`,
  `.bib`, `.sty` and `.cls` file: 16 documents, 1,181 pages.

| Document                                   | Pages | Pages tex-fmt changed | Pages Texfolia changed |
| ------------------------------------------ | ----- | --------------------- | ---------------------- |
| higher_categories_thesis (tex-fmt's tests) | 209   | 2                     | 0                      |
| 2112.10752 (Latent Diffusion)              | 45    | 1                     | 0                      |
| 2302.13971 (LLaMA)                         | 27    | 1                     | 0                      |
| 2303.08774 (GPT-4 technical report)        | 100   | 1                     | 0                      |
| 2307.09288 (Llama 2)                       | 77    | 1                     | 0                      |
| 11 others                                  | 723   | 0                     | 0                      |

tex-fmt's changes: a line break after `\makebox[0pt]{`, `\textbf{`,
`\adjustbox{…}{` or, in LLaMA's `acl2023.sty`, `\def\And{` adds a space before
`\begin{tabular}` or `\begin{tikzcd}`; and in Latent Diffusion it wraps
`… \\%& 1.43\tiny…` as if `\\%` were an escaped `%`, turning a commented-out
table row back into code.

The representative files: p50 / p95 in milliseconds, three per small bucket
(its quartiles), the smallest file, and every large one.

### Per file: warm, in-process (native)

| File                                                                    |   Size | tex-fmt         | Texfolia            | tex-fmt, formatted | Texfolia, formatted |
| ----------------------------------------------------------------------- | -----: | --------------- | ------------------- | ------------------ | ------------------- |
| 2005.14165/graphs/sentiment.tex                                         |  178 B | 0.0030 / 0.0038 | **0.0009 / 0.0012** | 0.0028 / 0.0034    | **0.0009 / 0.0013** |
| 2005.14165/figures/training_flops.tex                                   |  616 B | 0.0102 / 0.0142 | **0.0034 / 0.0047** | 0.0053 / 0.0061    | **0.0013 / 0.0015** |
| 2005.14165/tables/dataset.tex                                           |  996 B | 0.0138 / 0.0180 | **0.0044 / 0.0059** | 0.0093 / 0.0107    | **0.0021 / 0.0025** |
| 2005.14165/content/6_broader_impacts/Energy.tex                         |   1 KB | 0.0330 / 0.0441 | **0.0086 / 0.0112** | 0.0078 / 0.0081    | **0.0019 / 0.0020** |
| 2005.14165/content/3_results/Word_Scrambling_and_Manipulation_Tasks.tex |   4 KB | 0.0648 / 0.0986 | **0.0208 / 0.0287** | 0.0170 / 0.0184    | **0.0048 / 0.0053** |
| 1706.03762/why_self_attention.tex                                       |   8 KB | 0.0954 / 0.219  | **0.0392 / 0.0555** | 0.0350 / 0.0452    | **0.0090 / 0.0114** |
| 2108.07258/society/economics.tex                                        |  12 KB | 0.165 / 0.314   | **0.0668 / 0.0927** | 0.0554 / 0.0702    | **0.0166 / 0.0212** |
| 2108.07258/capabilities/robotics.tex                                    |  22 KB | 0.597 / 0.770   | **0.154 / 0.202**   | 0.0918 / 0.107     | **0.0288 / 0.0334** |
| 2005.14165/content/appendices/results_on_all_tasks.tex                  |  31 KB | 0.457 / 0.802   | **0.193 / 0.469**   | 0.176 / 0.216      | **0.0696 / 0.0880** |
| 2302.13971/acl2023.tex                                                  |  42 KB | 0.568 / 0.895   | **0.240 / 0.495**   | 0.272 / 0.329      | **0.0928 / 0.111**  |
| 2307.09288/appendix.tex                                                 | 109 KB | 2.28 / 2.84     | **0.735 / 1.11**    | 0.712 / 1.14       | **0.243 / 0.513**   |
| 2303.08774/main.tex                                                     | 113 KB | 2.15 / 2.70     | **0.701 / 1.17**    | 0.751 / 1.06       | **0.251 / 0.346**   |
| 2203.02155/neurips_2021.tex                                             | 146 KB | 3.40 / 4.06     | **1.02 / 1.50**     | 0.854 / 1.12       | **0.280 / 0.353**   |
| higher_categories_thesis/higher_categories_thesis.tex                   | 694 KB | 13.31 / 14.67   | **5.70 / 6.66**     | 5.79 / 6.86        | **2.49 / 3.23**     |
| phd_dissertation/phd_dissertation.tex                                   | 713 KB | 8.44 / 9.79     | **3.52 / 4.36**     | 8.63 / 10.35       | **3.46 / 4.20**     |

### Per file: WebAssembly, Bun

| File                                                                    |   Size | tex-fmt         | Texfolia            | tex-fmt, formatted | Texfolia, formatted |
| ----------------------------------------------------------------------- | -----: | --------------- | ------------------- | ------------------ | ------------------- |
| 2005.14165/graphs/sentiment.tex                                         |  178 B | 0.0123 / 0.0203 | **0.0032 / 0.0046** | 0.0099 / 0.0149    | **0.0026 / 0.0041** |
| 2005.14165/figures/training_flops.tex                                   |  616 B | 0.0688 / 0.0995 | **0.0096 / 0.0157** | 0.0135 / 0.0210    | **0.0035 / 0.0057** |
| 2005.14165/tables/dataset.tex                                           |  996 B | 0.0848 / 0.143  | **0.0125 / 0.0170** | 0.0229 / 0.0355    | **0.0055 / 0.0081** |
| 2005.14165/content/6_broader_impacts/Energy.tex                         |   1 KB | 13.82 / 15.42   | **0.0248 / 0.0350** | 0.0209 / 0.0272    | **0.0049 / 0.0068** |
| 2005.14165/content/3_results/Word_Scrambling_and_Manipulation_Tasks.tex |   4 KB | 0.554 / 1.09    | **0.0459 / 0.0705** | 0.0504 / 0.0727    | **0.0126 / 0.0180** |
| 1706.03762/why_self_attention.tex                                       |   8 KB | 9.81 / 11.01    | **0.103 / 0.143**   | 0.119 / 0.302      | **0.0280 / 0.0494** |
| 2108.07258/society/economics.tex                                        |  12 KB | 5.43 / 6.80     | **0.139 / 0.357**   | 0.161 / 0.351      | **0.0346 / 0.0630** |
| 2108.07258/capabilities/robotics.tex                                    |  22 KB | 7.16 / 8.39     | **0.300 / 0.620**   | 0.294 / 0.530      | **0.0623 / 0.0866** |
| 2005.14165/content/appendices/results_on_all_tasks.tex                  |  31 KB | 29.98 / 33.11   | **0.432 / 0.749**   | 0.556 / 0.886      | **0.170 / 0.259**   |
| 2302.13971/acl2023.tex                                                  |  42 KB | 50.59 / 52.32   | **0.414 / 0.438**   | 0.735 / 1.25       | **0.172 / 0.401**   |
| 2307.09288/appendix.tex                                                 | 109 KB | 255.50 / 257.57 | **1.18 / 1.31**     | 2.44 / 3.06        | **0.606 / 0.908**   |
| 2303.08774/main.tex                                                     | 113 KB | 255.00 / 256.13 | **1.13 / 1.18**     | 2.44 / 2.93        | **0.622 / 0.902**   |
| 2203.02155/neurips_2021.tex                                             | 146 KB | 257.88 / 258.75 | **1.52 / 1.68**     | 2.81 / 3.45        | **0.615 / 1.16**    |
| higher_categories_thesis/higher_categories_thesis.tex                   | 694 KB | 282.00 / 286.94 | **9.28 / 13.13**    | 13.36 / 15.58      | **3.78 / 4.55**     |
| phd_dissertation/phd_dissertation.tex                                   | 713 KB | 26.40 / 30.09   | **7.53 / 8.98**     | 18.51 / 21.18      | **5.69 / 6.68**     |

### Per file: WebAssembly, Node 24

| File                                                                    |   Size | tex-fmt         | Texfolia            | tex-fmt, formatted | Texfolia, formatted |
| ----------------------------------------------------------------------- | -----: | --------------- | ------------------- | ------------------ | ------------------- |
| 2005.14165/graphs/sentiment.tex                                         |  178 B | 0.0151 / 0.0276 | **0.0036 / 0.0049** | 0.0133 / 0.0233    | **0.0031 / 0.0061** |
| 2005.14165/figures/training_flops.tex                                   |  616 B | 0.0683 / 0.121  | **0.0103 / 0.0187** | 0.0182 / 0.0313    | **0.0051 / 0.0082** |
| 2005.14165/tables/dataset.tex                                           |  996 B | 0.0993 / 0.185  | **0.0144 / 0.0227** | 0.0291 / 0.0460    | **0.0077 / 0.0122** |
| 2005.14165/content/6_broader_impacts/Energy.tex                         |   1 KB | 9.36 / 9.76     | **0.0239 / 0.0309** | 0.0258 / 0.0389    | **0.0080 / 0.0163** |
| 2005.14165/content/3_results/Word_Scrambling_and_Manipulation_Tasks.tex |   4 KB | 0.508 / 0.555   | **0.0482 / 0.0546** | 0.0648 / 0.0921    | **0.0207 / 0.0345** |
| 1706.03762/why_self_attention.tex                                       |   8 KB | 7.96 / 9.31     | **0.111 / 0.156**   | 0.143 / 0.290      | **0.0455 / 0.0990** |
| 2108.07258/society/economics.tex                                        |  12 KB | 4.73 / 5.58     | **0.148 / 0.294**   | 0.179 / 0.365      | **0.0494 / 0.0930** |
| 2108.07258/capabilities/robotics.tex                                    |  22 KB | 6.98 / 7.94     | **0.295 / 0.542**   | 0.322 / 0.564      | **0.0921 / 0.197**  |
| 2005.14165/content/appendices/results_on_all_tasks.tex                  |  31 KB | 23.21 / 25.89   | **0.456 / 0.759**   | 0.672 / 0.994      | **0.239 / 0.408**   |
| 2302.13971/acl2023.tex                                                  |  42 KB | 42.85 / 45.74   | **0.487 / 0.802**   | 0.876 / 1.35       | **0.221 / 0.406**   |
| 2307.09288/appendix.tex                                                 | 109 KB | 270.35 / 280.60 | **1.51 / 2.04**     | 2.74 / 3.55        | **0.849 / 1.21**    |
| 2303.08774/main.tex                                                     | 113 KB | 400.18 / 412.86 | **1.49 / 2.17**     | 2.71 / 3.40        | **0.808 / 1.16**    |
| 2203.02155/neurips_2021.tex                                             | 146 KB | 259.99 / 261.83 | **1.89 / 2.78**     | 3.70 / 4.40        | **0.926 / 1.33**    |
| higher_categories_thesis/higher_categories_thesis.tex                   | 694 KB | 281.01 / 282.12 | **8.24 / 8.56**     | 15.52 / 19.13      | **4.97 / 5.72**     |
| phd_dissertation/phd_dissertation.tex                                   | 713 KB | 27.52 / 31.62   | **7.69 / 7.88**     | 21.77 / 25.24      | **7.87 / 8.93**     |

### Per file: cold CLI

| File                                                                    |   Size | tex-fmt       | Texfolia          | tex-fmt, formatted | Texfolia, formatted |
| ----------------------------------------------------------------------- | -----: | ------------- | ----------------- | ------------------ | ------------------- |
| 2005.14165/graphs/sentiment.tex                                         |  178 B | 1.46 / 1.58   | **0.586 / 0.631** | 1.46 / 1.61        | **0.588 / 0.640**   |
| 2005.14165/figures/training_flops.tex                                   |  616 B | 1.46 / 1.57   | **0.597 / 0.645** | 1.46 / 1.59        | **0.590 / 0.641**   |
| 2005.14165/tables/dataset.tex                                           |  996 B | 1.48 / 1.63   | **0.603 / 0.669** | 1.47 / 1.66        | **0.593 / 0.657**   |
| 2005.14165/content/6_broader_impacts/Energy.tex                         |   1 KB | 1.30 / 1.47   | **0.609 / 0.666** | 1.25 / 1.43        | **0.592 / 0.650**   |
| 2005.14165/content/3_results/Word_Scrambling_and_Manipulation_Tasks.tex |   4 KB | 1.56 / 1.72   | **0.632 / 0.679** | 1.49 / 1.61        | **0.600 / 0.709**   |
| 1706.03762/why_self_attention.tex                                       |   8 KB | 1.87 / 2.02   | **0.660 / 0.713** | 1.78 / 1.97        | **0.618 / 0.666**   |
| 2108.07258/society/economics.tex                                        |  12 KB | 1.96 / 2.23   | **0.683 / 0.731** | 1.57 / 1.74        | **0.623 / 0.677**   |
| 2108.07258/capabilities/robotics.tex                                    |  22 KB | 2.43 / 2.62   | **0.793 / 0.909** | 1.64 / 1.81        | **0.653 / 0.705**   |
| 2005.14165/content/appendices/results_on_all_tasks.tex                  |  31 KB | 2.08 / 2.36   | **0.872 / 0.968** | 1.76 / 1.93        | **0.727 / 0.784**   |
| 2302.13971/acl2023.tex                                                  |  42 KB | 2.18 / 2.36   | **0.928 / 0.966** | 1.86 / 2.05        | **0.742 / 0.785**   |
| 2307.09288/appendix.tex                                                 | 109 KB | 4.05 / 4.27   | **1.46 / 1.56**   | 2.46 / 2.60        | **0.943 / 1.01**    |
| 2303.08774/main.tex                                                     | 113 KB | 4.13 / 4.36   | **1.45 / 1.50**   | 2.57 / 2.77        | **0.942 / 1.06**    |
| 2203.02155/neurips_2021.tex                                             | 146 KB | 5.08 / 5.29   | **1.77 / 1.92**   | 2.88 / 3.10        | **1.04 / 1.14**     |
| higher_categories_thesis/higher_categories_thesis.tex                   | 694 KB | 14.78 / 15.17 | **6.09 / 6.31**   | 7.77 / 7.99        | **3.04 / 3.16**     |
| phd_dissertation/phd_dissertation.tex                                   | 713 KB | 10.45 / 10.75 | **4.50 / 4.75**   | 10.32 / 10.58      | **3.90 / 4.04**     |

## Dependencies and sizes

Before is `main` at 9897bbff (tex-fmt); after is this change. Crates count every
unique runtime crate on any target (`cargo tree -e normal --target all`).

| Shipped artifact                               | Runtime crates before | after | Size before                   | after                     |
| ---------------------------------------------- | --------------------- | ----- | ----------------------------- | ------------------------- |
| `texfolia` CLI (and the VS Code bundle)        | 136                   | 49    | 4,296,264 B (Linux x86-64)    | 3,603,264 B (−16%)        |
| Language server (`texfolia_lsp`)               | 129                   | 29    | in the CLI                    | in the CLI                |
| `@texfolia/fmt` WebAssembly                    | tex-fmt's             | 17    | 1,534,325 B, 367,365 B Brotli | 76,148 B, 27,139 B Brotli |
| `@texfolia/lint` WebAssembly (`texfolia_wasm`) | 30                    | 29    | 596,640 B                     | 596,335 B                 |
| Node addon (`texfolia_node`)                   | 49                    | 48    | 1,162,768 B                   | 1,162,768 B               |
| `Cargo.lock`                                   | 171 packages          | 96    |                               |                           |

What went: tex-fmt and everything only it used (clap, clap_complete,
clap_mangen, regex, env_logger, colored, dirs, merge, similar, itertools,
web-time, toml 0.8 and more); rayon, rayon-core and either, replaced by
`std::thread::scope` in `crates/texfolia_cli/src/parallel.rs`; and winnow 0.7,
a duplicate that toml 0.9 pulled in next to winnow 1.0 (toml is now 1.x). The
remaining duplicates are bitflags 1 and 2, which never ship together (the
language server's lsp-types and the Node addon's napi), and syn 2 and 3, which
only run at compile time.

Why each remaining direct dependency stays:

| Crate                                | Dependency                          | Why                                                                                                      |
| ------------------------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `texfolia_core`                      | `serde` (alloc, derive)             | Serializes diagnostics, rules and the config for the bindings; compile-time only in the formatter module |
|                                      | `toml` (parse, optional)            | Reads `texfolia.toml` with spans for errors; behind `config`, so neither WebAssembly formatter has it    |
| `texfolia_cli`                       | `blake3`                            | Content hashes for the fmt and lint caches: fast on large files and collision-resistant                  |
|                                      | `ignore`                            | `.gitignore`-aware directory walking with git's rules                                                    |
|                                      | `serde`, `serde_json`               | The cache file and `lint --format json`                                                                  |
|                                      | `toml` (build)                      | Embeds the `texfolia init` starters                                                                      |
| `texfolia_lsp`                       | `lsp-server`, `lsp-types`           | The Language Server Protocol transport and types                                                         |
|                                      | `serde`, `serde_json`               | LSP messages                                                                                             |
| `texfolia_wasm`, `texfolia_fmt_wasm` | `wasm-bindgen` (=0.2.121)           | The JavaScript bindings; pinned to the `wasm-bindgen-cli` CI installs                                    |
| `texfolia_wasm`                      | `serde_json` (optional)             | `checkConfig` results as JSON                                                                            |
| `texfolia_node`                      | `napi`, `napi-derive`, `napi-build` | The Node-API addon                                                                                       |
|                                      | `serde`, `serde_json`               | Values passed to and from JavaScript                                                                     |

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
