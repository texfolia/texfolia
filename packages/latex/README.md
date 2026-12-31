# @texfolia/latex

The shared core of the Texfolia LaTeX toolchain for JavaScript:

- the diagnostics format every toolchain tool reports, and
- the `texfolia.toml` config file, with its JSON Schema and `editConfig` to
  change one key.

The editor, `@texfolia/lint` and the `texfolia` command line all use these, so
fmt, lint and prose read one config and report problems the same way. Parsing
and linting run in the Rust core, through `@texfolia/lint`. The Lezer grammars
for CodeMirror are in `@texfolia/codemirror-lang-latex`.

**Documentation:** [docs.texfolia.com/developers/packages/latex](https://docs.texfolia.com/developers/packages/latex/)

## Install

```sh
npm install @texfolia/latex
```

## Usage

```ts
import { formatDiagnostic } from "@texfolia/latex";
import { lint, parseConfig } from "@texfolia/lint";

const { config, diagnostics } = parseConfig(configText);
if (!config) throw new Error(diagnostics.map(formatDiagnostic).join("\n"));

for (const diagnostic of lint(source, {
  path: "main.tex",
  rules: config.lint?.rules,
}))
  console.log(formatDiagnostic(diagnostic));
// main.tex:12:1: error[unmatched-environment]: Unclosed environment “itemize”
```

## Development

```sh
bun run generate:diagnostic-schema # Regenerate schemas/diagnostic.schema.json
bun run build
bun test
```

## License

MIT
