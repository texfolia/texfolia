# @texfolia/synctex

Reads SyncTeX files and searches them in both directions: from a source line
to the boxes it produced in the PDF (forward search), and from a point in the
PDF to the source line (inverse search).

It reads `.synctex.gz` and plain `.synctex` files from pdfLaTeX, XeLaTeX and
LuaLaTeX, parsing while the file streams in. Searches follow the rules of the
reference C parser, and the tests check every answer against the official
`synctex` command line tool. It has no dependencies and runs in browsers, Node,
Bun and Workers.

The package is part of [Texfolia](https://github.com/texfolia/texfolia) and is
not published to npm yet.

## Usage

```ts
import { readSyncTex } from "@texfolia/synctex";

const response = await fetch("/build/main.synctex.gz");
const synctex = await readSyncTex(response, {
  // Map recorded paths to your own names; leave out everything else.
  resolveInput: (path) =>
    path.startsWith("/home/me/thesis/")
      ? path.slice("/home/me/thesis/".length)
      : undefined,
});

// Source to PDF: the boxes for line 42, usually lines of text.
const [box] = synctex.forward("chapters/intro.tex", 42);
// { path: "chapters/intro.tex", line: 42, page: 3, x: 133.8, y: 412.5, width: 343.7, height: 11.9 }

// PDF to source: the line at a point on page 3.
const found = synctex.inverse(3, 200, 418, { maxDistance: 24 });
// { path: "chapters/intro.tex", line: 42, page: 3, x: …, y: …, width: …, height: … }
```

Positions are in PDF points (1/72 in) from the top left of the unrotated page,
as PDF viewers measure them. `y` is a box's top edge and `height` runs to the
bottom of its depth.

## API

`readSyncTex(source, options)` reads a `Blob`, `Response`,
`ReadableStream<Uint8Array>` or `Uint8Array`, gzip-compressed or not, and
returns a `SyncTex`. Gzip is detected from the content and decompressed with the
platform's `DecompressionStream`. `parseSyncTex(content, options)` parses
uncompressed content that is already in memory.

| Option         | Meaning                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveInput` | Maps an input path, as TeX recorded it, to your own name, or returns `undefined` for files searches should never return, such as installed packages. |
| `maxBytes`     | Rejects files larger than this when uncompressed. Default 256 MiB.                                                                                   |
| `maxNodes`     | Rejects files with more nodes than this. Default 8,000,000.                                                                                          |
| `signal`       | An `AbortSignal` that stops reading.                                                                                                                 |

Errors in the file reject with a `SyncTexError`.

`SyncTex` has:

- `forward(path, line)`: the boxes that hold a source line, by page, with the
  box holding most of the line first. A line with no output, such as a blank
  line or a comment, takes the closest line that has some, trying the next line
  first, as the reference does. Empty for unknown files.
- `inverse(page, x, y, { maxDistance })`: the line at a point, with the box
  around the node found, or `null`. Without `maxDistance`, a point anywhere on
  the page finds the closest node, like the command line tool.
- `files`, `pages` and `size`: the known inputs, the page numbers, and the
  number of nodes kept.

## How it works

A SyncTeX file lists every box, glyph position, glue, kern and rule TeX
shipped out, with the input file and line that produced it. The reader keeps
them as a tree in typed arrays: one row per node, with box sizes in separate
columns, since most nodes are glyph positions. It builds the same tree as the
reference parser, including the details its searches depend on: the visible
size of horizontal boxes, boundary nodes at both ends of them, and the line
corrections it makes to leading glyph positions and to the kern and glue that
end a paragraph.

Forward search indexes lines on the first search. Inverse search finds the
smallest horizontal box containing the point, then the closest nodes to its
left and right.

Not supported: pdfTeX forms (`\pdfxform`), which are left out of searches,
and the `Post scriptum` transformations, which no engine writes and which are
rejected.

## Performance

`bun run bench:build` compiles a 293-page thesis with Docker and Texfolia's
TeX Live image; `bun run bench` reads and searches it. On a laptop with Bun:

| Measure        | Result                            |
| -------------- | --------------------------------- |
| File           | 2.1 MiB gzip, 9.3 MiB, 373k nodes |
| Read and parse | 68 ms, of which gzip 20 ms        |
| Memory kept    | 11 MiB                            |
| Forward search | 28 ms for the first, then 2 µs    |
| Inverse search | 22 µs                             |

## Tests

The tests read hand-made documents in `test/fixtures`, compiled with every
engine, and the answers of the `synctex` command line tool for every source
line and for a grid of points on every page. `bun run fixtures` regenerates
them with Docker and the public TeX Live image Texfolia's compiler is built
on (`ghcr.io/texfolia/texfolia-texlive`), so nothing needs building first.

```sh
bun test
```

## License

MIT
