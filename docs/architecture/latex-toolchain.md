# LaTeX toolchain core

The open-source LaTeX tools (fmt, lint, prose, and the language server, see
NAT-523) share one core: the Rust parser in
[`texfolia_core`](../../crates/texfolia_core/), and, for JavaScript,
[`@texfolia/latex`](../../packages/latex/README.md) with the config file and
diagnostics format. The user-facing reference
is on [docs.texfolia.com/developers/packages/latex](../../apps/docs/content/docs/developers/packages/latex.md).
This page records why it is shaped this way (NAT-524, decided by Nate on
2026-12-02).

## What the package holds

`@texfolia/latex` holds diagnostics and config. It started with the Lezer
parser at `./syntax` too, but once the Rust core took over parsing for lint,
the CLI and the language server (NAT-539..542), only CodeMirror users loaded
Lezer. Nate decided on 2026-12-04 to keep the name `@texfolia/latex` and move
the grammars to `@texfolia/codemirror-lang-latex`, the same split as
`@lezer/javascript` and `@codemirror/lang-javascript`, folded into one
package.

## Parser: Lezer for the editor, Rust for the tools

The LaTeX and BibTeX grammars are in `@texfolia/codemirror-lang-latex`, with
the bare parsers at its `./syntax` entry for use without CodeMirror.

- **Why Lezer in the editor.** It is incremental, handles verbatim
  environments, `\verb`, math modes and comments, and recovers from
  half-typed documents, which highlighting and folding need.
- **No props in the grammar.** The generated parsers have no highlighting
  baked in; `@texfolia/codemirror-lang-latex` adds it with
  `parser.configure({ props })`.
- **Why not Lezer for lint.** NAT-533 measured Lezer parsing at about 70% of
  lint time. The Rust core's single-pass scanner replaced it for lint,
  `texfolia` and the language server.
- **What else doesn't use it.** `@texfolia/latex-prose` keeps its own
  incremental scanner (NAT-516). `@texfolia/fmt` keeps upstream tex-fmt's
  Rust parser, shipped unmodified as WebAssembly. Both still share the config
  and diagnostics format.

## Config: texfolia.toml

One `texfolia.toml` at the project root, with a table per tool. TOML matches
`tex-fmt.toml`, Ruff and Taplo. `[fmt]` uses tex-fmt's keys and names
unchanged, so a `tex-fmt.toml` copies in as is; a test checks the keys against
`@texfolia/fmt`. `[lint.rules]` sets levels by rule code.

The Rust parser in
[`config.rs`](../../crates/texfolia_core/src/config.rs) is the only validator.
The CLI and the language server call it directly. In JavaScript,
`parseConfig` from `@texfolia/lint` runs it through the Node-API addon or
`texfolia_wasm`; the web app uses the WebAssembly build in the browser and in
its Worker, which imports the `.wasm` file as a compiled module through the
package's `workerd` entry. `@texfolia/latex` only has the result's types.

[`schemas/texfolia.schema.json`](../../packages/latex/schemas/texfolia.schema.json)
is written by hand, for editor completion, hover help and checks as you type.
`bun run --cwd packages/lint schema:rules` fills in the lint rule codes. The
web app serves it at `https://texfolia.com/schema.json`, its `$id`; until
the app launches, point `#:schema` at the `node_modules` copy.

Fixtures in [`packages/latex/test/config`](../../packages/latex/test/config)
keep the two in step. Each `.toml` has the parser's result beside it as
`.json`, which `cargo test` checks (`UPDATE_CONFIG_FIXTURES=1` rewrites them).
`@texfolia/latex`'s tests check the schema agrees on every one with Ajv and
with Taplo, and `@texfolia/lint`'s tests check the Node and WebAssembly
bindings return the same results. `rust-only/` holds mistakes JSON Schema
can't express, such as a `wrap-chars` entry outside the Basic Multilingual
Plane.

An invalid config gives no config and `config` errors pointing at the
mistake. Tools report them and stop, rather than run with part of the
settings. Unknown `[lint.rules]` codes are warnings, and the config still
applies.

Settings in the web app edits one key at a time with `editConfig`, keeping
comments and the rest of the file. Before writing a value, it asks the parser
whether the file would still be valid, and shows the parser's message instead
of writing it.

## Diagnostics format

[`diagnostics.ts`](../../packages/latex/src/diagnostics.ts) defines
`Diagnostic`: `source`, `code`, `severity`, `message`, an optional `path`,
1-based `line`/`column`/`endLine`/`endColumn`, optional `fixes`, and
optional `data`.

- **Lines and columns, not offsets.** The CLI prints them and LSP uses them,
  and compile diagnostics only have lines, for files the editor may not have
  open. `column` is optional; without it a diagnostic covers whole lines.
  Producers that work in offsets convert with `LineIndex` and `rangeOf`.
- **UTF-16 columns.** JavaScript strings, CodeMirror and LSP's default
  position encoding all count UTF-16 code units, so nothing converts.
- **`code` is stable.** Config files refer to it, so renaming a code is a
  breaking change.
- **`data` is per code.** Facts an action needs that the range and message
  don't hold, such as the undefined key of `unknown-citation` for "Add
  reference". LSP's `Diagnostic.data` has the same role. Each code that sets
  it exports a typed reader (`unknownCitationKey` in
  `@texfolia/latex-analysis`), so callers don't read the record directly.
- **Consumers.** `toCodeMirrorDiagnostic` (in `@texfolia/codemirror-lang-latex`)
  for the editor, `formatDiagnostic` for command-line output, and
  `toLspDiagnostic` for the language server.

## Compile diagnostics

The compiler keeps its own wire format (`Diagnostic` in
[`packages/contracts`](../../packages/contracts/src/diagnostics.ts), stored in
`project_job.diagnostics`), with TeX-specific fields such as `kind`,
`missing`, `context` and `hint`. The editor maps them into the shared format
at its edge, in
[`apps/web/src/lib/compile/diagnostics.ts`](../../apps/web/src/lib/compile/diagnostics.ts):
`source: "compile"`, `code` from `kind`, whole-line ranges. The compiler and
the AI tool are unchanged.

## Project analysis diagnostics

Checks across a project's files (undefined labels, unknown citations,
duplicate or unused bibliography entries, missing included files, unused
images) live in the private `@texfolia/latex-analysis` package and report
`source: "project"` diagnostics with these codes: `undefined-label`,
`unknown-citation`, `duplicate-bib-key`, `unused-bib-entry`,
`missing-file` and `unused-image` (NAT-530, decided by Nate on 2026-12-02).
They used to have an app-only `LatexProblem` shape with offsets and extra
fields; now the Problems view, the editor and the compile and config problems
all use `FileDiagnostic`.

- **Suggestions are unsafe fixes.** An unknown citation's similar keys are
  fixes that replace the key. Each is a guess at a typo, so none is safe and
  `--fix` never picks one. The editor labels them "Use “key”" and applies one
  only while the range still holds the undefined key, because the analysis
  runs in a worker and can be a few edits behind.
- **Unused images cover the whole file.** They are reported on line 1 with no
  column; `unusedImagePath` tells the Problems view to show only the path and
  offer Delete.

## Lint: @texfolia/lint

The linter is its own package, [`@texfolia/lint`](../../packages/lint/README.md),
depending on `@texfolia/latex`; `texfolia lint` in the `texfolia` package
(`packages/cli`) and the editor run it, and the language server will after v1
(NAT-526 and NAT-527, decided by Nate on 2026-12-02). The user-facing reference, with every rule, is on
[docs.texfolia.com/developers/packages/lint](../../apps/docs/content/docs/developers/packages/lint.md).

- **Syntax checks are lint rules.** The Rust core reports
  `unmatched-environment`, `unmatched-brace` and `unmatched-math` with source
  `syntax`, alongside the other rules. CodeMirror users show them with
  `@texfolia/lint` and `toCodeMirrorDiagnostic`.
- **Safe and unsafe fixes, as in Ruff and Biome.** `DiagnosticFix.safe` is
  true when a fix only corrects the problem reported. `--fix` applies safe
  fixes, `--unsafe-fixes` all of them, and the editor offers both, labelling
  unsafe ones. A missing flag means unsafe, so a tool that forgets it doesn't
  rewrite documents unasked.
- **Incremental Rust core, packaged for browser and Node.**
  [`texfolia_core`](../../crates/texfolia_core/src/document.rs) scans and
  checks syntax and lint rules in one incremental pass over a UTF-16 buffer,
  with paragraph-bounded recovery. `@texfolia/lint` exposes the WebAssembly
  build in browsers ([`browser.ts`](../../packages/lint/src/browser.ts)) and
  native bindings with a WebAssembly fallback in Node
  ([`node.ts`](../../packages/lint/src/node.ts)), so the web editor can lint on
  every keystroke without re-walking a Lezer syntax tree.
- **The first rule set** came from ChkTeX's and lacheck's checks and l2tabu,
  keeping those that are right in modern documents and leaving out the noisy
  ones (italic corrections, intersentence spacing, parenthesis spacing,
  `$…$`). It was measured on twelve arXiv papers: no error-level false
  positives, and every paper that compiled still compiled, with the same page
  count, after applying all fixes. `script-braces` only checks digits, because
  `W_qV` and `\nabla_jv` are usually meant as written.
- **Suppressions** are `% texfolia-ignore` comments naming rule codes (Biome's
  and Ruff's model, with ChkTeX's trailing-comment placement), and
  `unused-suppression` reports ones that cover nothing.
- **Opinionated, with fixes that resolve.** Nate chose to keep the rules on
  and opinionated, as long as the fixes clear them easily. So most rules have
  a safe fix, `texfolia lint --fix` and the editor's **Fix all** apply every
  safe fix at once, and a rule whose common case can be fixed safely gets a
  safe fix for that case: `{\bf x}` becomes `\textbf{x}` unless another font
  change is in or around the group. On the arXiv sample, `--fix` alone cleared
  every `nonbreaking-space` problem and 209 of 220 `deprecated-font-command`
  problems, and every paper still compiled the same.
