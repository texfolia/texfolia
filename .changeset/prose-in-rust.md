---
"@texfolia/prose": minor
"@texfolia/lint": patch
---

Rename `@texfolia/latex-prose` to `@texfolia/prose` and read documents with the Rust parser the rest of the toolchain uses, as WebAssembly: call `initProse()` first. `ProseDocument` takes edits with `replace` and has `runs()` and `source()`, words carry their decoded `text`, `countWords` takes a project's files, and `macros` lists each argument as `"prose"` or `"skip"`. `decodeLatexWord`, `extractWords`, `wordEvents`, `macroSignatures`, `maskLatexSource`, `scanBalanced`, `skipSpace` and `resolveTexInclude` are gone. In `@texfolia/lint`, an analysis document's symbols include the commands it defines.
