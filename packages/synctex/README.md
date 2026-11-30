# @texfolia/synctex

Reads SyncTeX files and searches them in both directions: from a source line
to the boxes it produced in the PDF (forward search), and from a point in the
PDF to the source line (inverse search).

It reads `.synctex.gz` and plain `.synctex` files from pdfLaTeX, XeLaTeX and
LuaLaTeX, parsing while the file streams in. Searches follow the rules of the
reference C parser, and the tests check every answer against the official
`synctex` command line tool. It has no dependencies and runs in browsers, Node,
Bun and Workers.

**Documentation:** [docs.texfolia.com/developers/packages/synctex](https://docs.texfolia.com/developers/packages/synctex/)

## Install

```sh
npm install @texfolia/synctex
```

## Usage

```ts
import { readSyncTex } from "@texfolia/synctex";

const synctex = await readSyncTex(await fetch("/build/main.synctex.gz"));

// Source to PDF: the boxes for line 42.
const [box] = synctex.forward("chapters/intro.tex", 42);

// PDF to source: the line at a point on page 3.
const found = synctex.inverse(3, 200, 418, { maxDistance: 24 });
```

See the [documentation](https://docs.texfolia.com/developers/packages/synctex/)
for coordinates, path mapping, limits, performance, and the API reference.

## Development

The tests read hand-made documents in `test/fixtures`, compiled with every
engine, and the answers of the `synctex` command line tool for every source
line and for a grid of points on every page. `bun run fixtures` regenerates
them with Docker and the public TeX Live image Texfolia's compiler is built
on (`ghcr.io/texfolia/texfolia-texlive`), so nothing needs building first.

`bun run bench:build` compiles a 293-page thesis with Docker and Texfolia's
TeX Live image; `bun run bench` reads and searches it.

```sh
bun test
```

## License

MIT
