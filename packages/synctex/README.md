# @texfolia/synctex

Reads SyncTeX files and searches them in both directions: from a source line
to the boxes it produced in the PDF (forward search), and from a point in the
PDF to the source line (inverse search). Use it in any PDF viewer or editor.

It reads `.synctex.gz` and plain `.synctex` files from pdfLaTeX, XeLaTeX and
LuaLaTeX, parsing while the file streams in. Searches follow the rules of the
reference C parser, and the tests check every answer against the official
`synctex` command line tool. It keeps files compact, at about 5 to 9 bytes per
node, so a 3,000-page document takes about 15 to 30 MB. It has no
dependencies and runs in browsers, Node, Bun, Deno and Cloudflare Workers.

**Documentation:** [docs.texfolia.com/developers/packages/synctex](https://docs.texfolia.com/developers/packages/synctex/)

## Install

```sh
npm install @texfolia/synctex
```

## Usage

```ts
import { readSyncTex } from "@texfolia/synctex";

const root = "/home/me/thesis/./";
const synctex = await readSyncTex(await fetch("/build/main.synctex.gz"), {
  // Your names for the inputs TeX recorded; undefined leaves one out.
  resolveInput: (path) =>
    path.startsWith(root) ? path.slice(root.length) : undefined,
});

// Source to PDF: the boxes for line 42.
const [box] = synctex.forward("chapters/intro.tex", 42);

// PDF to source: the line at a point on page 3.
const found = synctex.inverse(3, 200, 418, { maxDistance: 24 });
```

See the [documentation](https://docs.texfolia.com/developers/packages/synctex/)
for coordinates, PDF.js, Node and command line use, path mapping, limits,
performance, and the API reference.

## Development

```sh
bun test
```

The tests read hand-made documents in `test/fixtures`, compiled with every
engine, and the answers of the `synctex` command line tool for every source
line and for a grid of points on every page. `bash scripts/generate-fixtures.sh` regenerates
them with Docker and a public TeX Live image
(`ghcr.io/texfolia/texfolia-texlive`), so nothing needs building first.

`bun scripts/check-runtimes.ts` runs the same searches in Bun, Node, Deno, workerd
and Chromium, whichever are installed, and checks that they agree.

`bash bench/build.sh` compiles generated documents of about 25, 300 and 3,000
pages with each engine, using Docker and the same image. Then:

- `bun bench/run.ts` measures reading time, peak and kept memory, and search
  times, under Bun and Node. `--baseline <git ref>` measures that revision as
  well, for before and after numbers.
- `bun bench/compare.ts <git ref>` checks that this checkout gives exactly
  the answers of that revision on every document.

## License

MIT
