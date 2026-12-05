---
title: "@texfolia/synctex"
description: Read SyncTeX files and search from source to PDF and back.
---

`@texfolia/synctex` reads SyncTeX files and searches them in both directions:
from a source line to the boxes it produced in the PDF (forward search), and from
a point in the PDF to the source line (inverse search). Use it in any PDF viewer
or editor.

It reads `.synctex.gz` and plain `.synctex` files from pdfLaTeX, XeLaTeX, and
LuaLaTeX, parsing while the file streams in. Searches follow the rules of the
reference C parser, and the tests check every answer against the official
`synctex` command-line tool. It has no dependencies, and runs in browsers, Node,
Bun, Deno, and Cloudflare Workers.

## Install

`@texfolia/synctex` isn't on npm yet. This is how it will install:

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
bottom of its depth. Pages are numbered from 1, in the order of the PDF.

### Paths

TeX records each input as it opened it, usually as an absolute path such as
`/home/me/thesis/./chapters/intro.tex`. `resolveInput` maps those to the names
your editor uses, and returns `undefined` for files that searches should never
return, such as installed packages and classes. Without it, every input keeps
its recorded path.

### With PDF.js

PDF.js measures from the bottom left of the page's box, so convert with the
page's `view` (its box in PDF space) and the viewport:

```ts
import { readSyncTex } from "@texfolia/synctex";
import type { PageViewport, PDFPageProxy } from "pdfjs-dist";

const synctex = await readSyncTex(await fetch("main.synctex.gz"));

// PDF to source: a click on a page's canvas, in CSS pixels.
function sourceAt(
  page: PDFPageProxy,
  viewport: PageViewport,
  event: MouseEvent,
) {
  const [pdfX, pdfY] = viewport.convertToPdfPoint(event.offsetX, event.offsetY);
  const [left, , , top] = page.view;
  return synctex.inverse(page.pageNumber, pdfX - left, top - pdfY, {
    maxDistance: 24,
  });
}

// Source to PDF: where to draw a highlight on that page's canvas.
function highlight(
  page: PDFPageProxy,
  viewport: PageViewport,
  path: string,
  line: number,
) {
  const box = synctex
    .forward(path, line)
    .find(({ page: number }) => number === page.pageNumber);
  if (!box) return null;
  const [left, , , top] = page.view;
  const [x1, y1, x2, y2] = viewport.convertToViewportRectangle([
    left + box.x,
    top - box.y,
    left + box.x + box.width,
    top - box.y - box.height,
  ]);
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}
```

`convertToPdfPoint` and `convertToViewportRectangle` also handle the page's
rotation and the viewport's scale.

### From Node, Bun, or Deno

`readSyncTex` takes a `Blob`, a `Response`, a `ReadableStream`, or bytes, so it
can stream a file from disk. A small command line tool, like
`synctex view` and `synctex edit`:

```js
// Run from the folder you compiled in:
//   node synctex.mjs main.synctex.gz view chapters/intro.tex 42
//   node synctex.mjs main.synctex.gz edit 3 200 418
import { openAsBlob } from "node:fs";
import { resolve } from "node:path";

import { readSyncTex } from "@texfolia/synctex";

const [file, command, ...args] = process.argv.slice(2);
// Name inputs by their path from this folder, and leave out the others,
// such as installed packages.
const root = `${process.cwd()}/`;
const synctex = await readSyncTex(await openAsBlob(file), {
  resolveInput: (path) => {
    const full = resolve(root, path);
    return full.startsWith(root) ? full.slice(root.length) : undefined;
  },
});

if (command === "view") {
  const [path, line] = args;
  console.log(synctex.forward(path, Number(line)));
} else {
  const [page, x, y] = args.map(Number);
  console.log(synctex.inverse(page, x, y));
}
```

In Bun, pass `Bun.file(path)`; in Deno, `(await Deno.open(path)).readable`.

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

## Limits

There are no limits by default. For files you don't trust, such as uploads,
set `maxBytes` and `maxNodes`. Once read, a node takes about 5 to 9 bytes. In
V8, reading peaks at about 25 bytes per node, decompression included. A page of
dense text has about 1,300 nodes, and a file has a node for every 25 bytes or
so, uncompressed.

## How it works

A SyncTeX file lists every box, glyph position, glue, kern, and rule TeX shipped
out, with the input file and line that produced it. The reader builds the same
tree as the reference parser, including the details its searches depend on: the
visible size of horizontal boxes, boundary nodes at both ends of them, and the
line corrections it makes to leading glyph positions and to the kern and glue
that end a paragraph.

It keeps the tree compact, in typed arrays rather than an object per node:

- Most nodes are points, so only boxes and rules keep a size, and only they and
  kerns a width, each in a column with a row per such node.
- Consecutive nodes mostly share a source line and a baseline, so those columns
  keep a row per change.
- A bitmap with running counts finds a node's row in any of these columns in
  constant time.
- Lines and files are stored this way while the file streams in, as soon as
  they can no longer change, so reading never holds a full-size copy of them.

Forward search indexes runs of nodes by file and line on the first search, with
a counting sort. Searches decode the pages they look at into flat columns and
keep the last few, so that searches on the same pages, as when following the
cursor or clicking around the page shown, decode nothing.

Not supported: pdfTeX forms (`\pdfxform`), which are left out of searches, and
`Post scriptum` transformations, which no engine writes and which are rejected.

## Performance

Generated documents of about 300 and 3,000 pages, compiled with each engine,
read and searched with Node 24 (V8, as in Chrome and Workers) on a laptop.
Each cell shows the earlier reader, which kept a row per node in every
column, then the compact form above. `bun run bench` in the repository
measures the same, under Bun as well.

| Document              | Nodes | Read (ms) | Peak memory (MiB) | Kept (MiB)  | First forward (ms) | Forward (µs) | Inverse, new page (µs) | Inverse, same page (µs) |
| --------------------- | ----: | --------- | ----------------- | ----------- | ------------------ | ------------ | ---------------------- | ----------------------- |
| 293 pages, pdfLaTeX   |  374k | 95 → 88   | 42 → 27           | 10.3 → 3.2  | 38 → 14            | 1.8 → 2.7    | 22 → 41                | 19 → 13                 |
| 293 pages, XeLaTeX    |  167k | 51 → 47   | 27 → 23           | 5.6 → 2.8   | 24 → 9             | 1.2 → 1.5    | 13 → 21                | 7.9 → 5.3               |
| 293 pages, LuaLaTeX   |  416k | 98 → 99   | 44 → 28           | 11.4 → 3.8  | 57 → 21            | 2.9 → 3.9    | 24 → 42                | 21 → 14                 |
| 2,915 pages, pdfLaTeX |  3.7M | 909 → 850 | 241 → 87          | 87.6 → 17.0 | 335 → 42           | 3.3 → 4.9    | 23 → 44                | 21 → 13                 |
| 2,919 pages, XeLaTeX  |  1.7M | 416 → 421 | 121 → 71          | 41.1 → 13.4 | 121 → 47           | 2.6 → 2.5    | 15 → 23                | 12 → 5.7                |
| 2,919 pages, LuaLaTeX |  4.2M | 952 → 926 | 260 → 101         | 99.0 → 23.0 | 433 → 90           | 3.9 → 5.5    | 26 → 45                | 23 → 14                 |

Reading includes gzip, which takes about half the time in Node and less in
browsers. Peak memory is how much the process grew while reading, garbage
included; kept memory is what the result holds. Forward is the mean over
every line of every file after the first search, which builds the index.
Inverse is the mean over random points, on random pages or all on one page: a
search on a page it hasn't decoded recently decodes it first, in about 20 µs.

## API reference

### `readSyncTex(source, options?): Promise<SyncTex>`

Reads a `Blob`, `Response`, `ReadableStream<Uint8Array>`, or `Uint8Array`,
gzip-compressed or not. Gzip is detected from the content and decompressed with
the platform's `DecompressionStream`.

| `ReadSyncTexOptions` field | Meaning                                                                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolveInput`             | Maps an input path, as TeX recorded it, to your own name, or returns `undefined` for files searches should never return, such as installed packages |
| `maxBytes`                 | Rejects files larger than this when uncompressed. No limit by default.                                                                              |
| `maxNodes`                 | Rejects files with more nodes than this. No limit by default.                                                                                       |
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
