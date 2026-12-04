# @texfolia/latex

The shared core of the Texfolia LaTeX toolchain:

- `@texfolia/latex/syntax`: Lezer parsers for LaTeX and BibTeX, and
  `checkSyntax` for unbalanced environments, braces and math.
- `@texfolia/latex`: the diagnostics format every toolchain tool reports, and
  the `texfolia.toml` config file with its JSON Schema.

The editor (through `@texfolia/codemirror-lang-latex`), the command-line tools
and the language server all use these, so fmt, lint and prose read one config
and report problems the same way.

**Documentation:** [docs.texfolia.com/developers/packages/latex](https://docs.texfolia.com/developers/packages/latex/)

## Install

```sh
npm install @texfolia/latex @lezer/common @lezer/lr
```

`@lezer/common` and `@lezer/lr` are only needed for `@texfolia/latex/syntax`.

## Usage

```ts
import { formatDiagnostic } from "@texfolia/latex";
import { checkSyntax } from "@texfolia/latex/syntax";
import { parseConfig } from "@texfolia/lint";

const { config, diagnostics } = parseConfig(configText);
if (!config) throw new Error(diagnostics.map(formatDiagnostic).join("\n"));

for (const diagnostic of checkSyntax(source, {
  path: "main.tex",
  rules: config.lint?.rules,
}))
  console.log(formatDiagnostic(diagnostic));
// main.tex:12:1: error[unmatched-environment]: Unclosed environment “itemize”
```

## Development

```sh
bun run build:grammar # Regenerate the Lezer parsers from src/syntax/*.grammar
bun run schemas       # Regenerate schemas/diagnostic.schema.json
bun run build
bun test
```

## License

MIT
