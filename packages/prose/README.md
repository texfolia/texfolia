# @texfolia/prose

Extracts the prose of a LaTeX document, mapped to its source. Word counts,
spell checkers, grammar checkers and other prose tools can read plain text and
still point back at the right place in the `.tex` file, which `detex`,
`opendetex` and `texcount` don't allow.

It is Texfolia's Rust LaTeX parser compiled to WebAssembly, without
dependencies, and runs in browsers, Node and Bun.

**Documentation:** [docs.texfolia.com/developers/packages/prose](https://docs.texfolia.com/developers/packages/prose/)

## Install

```sh
npm install @texfolia/prose
```

## Usage

```ts
import { initProse, ProseDocument } from "@texfolia/prose";

await initProse();

const source = String.raw`\section{Intro}
A \emph{well-known} caf\'e, see \ref{fig:a} and $x^2$. % comment`;
const document = new ProseDocument(source);

for (const { text } of document.runs()) console.log(text);
// Intro
// A well-known café, see 1 and X.

const { from, to } = document.source(1, 13, 17); // "café"
source.slice(from, to); // caf\'e
```

See the [documentation](https://docs.texfolia.com/developers/packages/prose/)
for single words, texcount-compatible word counts, your own macros, and the API
reference.

## Development

The extractor is `crates/texfolia_core/src/prose.rs`. `bun run build:wasm`
rebuilds `src/wasm` from `crates/texfolia_prose_wasm` through Turbo (it needs
Cargo, the `wasm32-unknown-unknown` target and `wasm-bindgen-cli` 0.2.121).
Then:

```sh
bun run build
bun test
```

## License

MIT
