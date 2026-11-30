---
title: "@texfolia/synctex"
description: Read SyncTeX files and search from source to PDF and back.
---

`@texfolia/synctex` reads SyncTeX files and searches them in both directions:
from a source line to the boxes it produced in the PDF (forward search), and from
a point in the PDF to the source line (inverse search).

It reads `.synctex.gz` and plain `.synctex` files from pdfLaTeX, XeLaTeX, and
LuaLaTeX, parsing while the file streams in. Searches follow the rules of the
reference C parser, and the tests check every answer against the official
`synctex` command-line tool. It has no dependencies.

## Install

```sh
npm install @texfolia/synctex
```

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

Positions are in PDF points (1/72 in) from the top left of the unrotated page, as
PDF viewers measure them. `y` is a box's top edge, and `height` runs to the
bottom of its depth.

## Searching

- **Forward search** returns the boxes that hold a source line, by page, with
  the box holding most of the line first. A line with no output, such as a blank
  line or a comment, takes the closest line that has some, trying the next line
  first, as the reference parser does. It returns nothing for unknown files.
- **Inverse search** finds the smallest horizontal box containing the point,
  then the closest nodes to its left and right, and returns their line with the
  box around the node found. Without `maxDistance`, a point anywhere on the page
  finds the closest node, like the command-line tool. With it, points farther
  away return `null`.

## How it works

A SyncTeX file lists every box, glyph position, glue, kern, and rule TeX shipped
out, with the input file and line that produced it. The reader keeps them as a
tree in typed arrays: one row per node, with box sizes in separate columns,
since most nodes are glyph positions. It builds the same tree as the reference
parser, including the details its searches depend on: the visible size of
horizontal boxes, boundary nodes at both ends of them, and the line corrections
it makes to leading glyph positions and to the kern and glue that end a
paragraph.

Forward search indexes lines on the first search.

Not supported: pdfTeX forms (`\pdfxform`), which are left out of searches, and
`Post scriptum` transformations, which no engine writes and which are rejected.

## Performance

A 293-page thesis, read and searched with Bun on a laptop:

| Measure        | Result                            |
| -------------- | --------------------------------- |
| File           | 2.1 MiB gzip, 9.3 MiB, 373k nodes |
| Read and parse | 68 ms, of which gzip 20 ms        |
| Memory kept    | 11 MiB                            |
| Forward search | 28 ms for the first, then 2 µs    |
| Inverse search | 22 µs                             |

## API reference

### `readSyncTex(source, options?): Promise<SyncTex>`

Reads a `Blob`, `Response`, `ReadableStream<Uint8Array>`, or `Uint8Array`,
gzip-compressed or not. Gzip is detected from the content and decompressed with
the platform's `DecompressionStream`.

| `ReadSyncTexOptions` field | Meaning                                                                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveInput`             | Maps an input path, as TeX recorded it, to your own name, or returns `undefined` for files searches should never return, such as installed packages |
| `maxBytes`                 | Rejects files larger than this when uncompressed. Default 256 MiB.                                                                                  |
| `maxNodes`                 | Rejects files with more nodes than this. Default 8,000,000.                                                                                         |
| `signal`                   | An `AbortSignal` that stops reading                                                                                                                 |

### `parseSyncTex(content, options?): SyncTex`

Parses uncompressed content (`string` or `Uint8Array`) that is already in
memory. Takes `SyncTexOptions`: the same options, except `signal`.

### `class SyncTex`

| Member                                 | Returns              | Meaning                           |
| -------------------------------------- | -------------------- | --------------------------------- |
| `forward(path, line)`                  | `SyncTexBox[]`       | The boxes that hold a source line |
| `inverse(page, x, y, { maxDistance })` | `SyncTexBox \| null` | The line at a point               |
| `files`                                | `readonly string[]`  | The known input files             |
| `pages`                                | `readonly number[]`  | The page numbers                  |
| `size`                                 | `number`             | The number of nodes kept          |

`SyncTexBox` has `path`, `line`, `page`, `x`, `y`, `width`, and `height`.
`InverseSearchOptions` has `maxDistance`.

### `class SyncTexError`

Thrown, or rejected, for files that aren't valid SyncTeX or that exceed a limit.
