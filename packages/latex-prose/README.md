# @texfolia/latex-prose

Extracts the prose of a LaTeX document, with each word's range in the source.
Word counts, spell checking, grammar checking and other prose tools can read
plain text and still point back at the right place in the `.tex` file, which
`detex`, `opendetex` and `texcount` don't allow.

It has no dependencies and runs in browsers, Node, Bun and Workers.

**Documentation:** [docs.texfolia.com/developers/packages/latex-prose](https://docs.texfolia.com/developers/packages/latex-prose/)

## Install

```sh
npm install @texfolia/latex-prose
```

## Usage

```ts
import { decodeLatexWord, extractProse } from "@texfolia/latex-prose";

const text = String.raw`\section{Intro}
A well-known caf\'e, see \ref{fig:a} and $x^2$. % comment`;

for (const item of extractProse(text, { mode: "check" })) {
  if (item.type !== "prose") continue;
  console.log(
    item.from,
    item.to,
    item.role,
    decodeLatexWord(text.slice(item.from, item.to)),
  );
}
// 9 14 headers Intro
// 16 17 text A
// 18 22 text well
// …
```

To keep a file's prose up to date as it is edited, keep a `ProseDocument` and
call `setText`: it parses again only what the change can affect.

See the [documentation](https://docs.texfolia.com/developers/packages/latex-prose/)
for `ProseDocument`, the `count` and `check` modes, texcount-compatible word
counts, macro signatures, and the API reference.

## Development

```sh
bun test
# Compare with the previous implementation (test/reference) on more fuzzed documents
bun run test/differential.ts 20000
# Benchmark in Bun, Chromium, Firefox and WebKit (see bench/run.ts)
bun run bench/run.ts [corpus directory]
```

## License

MIT
