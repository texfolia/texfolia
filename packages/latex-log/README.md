# @texfolia/latex-log

Parses LaTeX logs into structured diagnostics: errors, warnings, bad boxes,
missing files, packages and fonts, and undefined references and citations, each
with its file and line where the log gives them.

It reads pdfLaTeX, XeLaTeX and LuaLaTeX transcripts (`.log`), wrapped at TeX's
default 79 columns or not, with or without `-file-line-error`, and BibTeX and
Biber output (`.blg` or console) in the same pass. It has no dependencies and
runs in browsers, Node, Bun and Workers.

**Documentation:** [docs.texfolia.com/developers/packages/latex-log](https://docs.texfolia.com/developers/packages/latex-log/)

## Install

```sh
npm install @texfolia/latex-log
```

## Usage

```ts
import { parseLatexLog, projectFileResolver } from "@texfolia/latex-log";

const diagnostics = parseLatexLog(log, {
  resolvePath: projectFileResolver(["main.tex", "chapters/intro.tex"], {
    mainFile: "main.tex",
  }),
  mainFile: "main.tex",
  hints: true,
});
// [{ severity: "error", kind: "error", source: "tex",
//    message: "Undefined control sequence.", path: "chapters/intro.tex", line: 12, … }]
```

See the [documentation](https://docs.texfolia.com/developers/packages/latex-log/)
for every diagnostic field, path mapping, hints, and how the parser works.

## Development

The tests read transcripts of hand-made documents in `test/fixtures`, compiled
with every engine, wrapped and unwrapped. `bun run fixtures` regenerates them
with Docker and Texfolia's compiler image. Never add logs of real documents:
they contain the document's text.

```sh
bun test
```

## License

MIT
