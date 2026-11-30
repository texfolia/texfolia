---
title: Project analysis
description: Diagnostics and completions that know every file in a project.
---

A LaTeX document spans many files: labels in one chapter, references in
another, and citations in a `.bib` file. Project analysis reads them all, so
completions and diagnostics see the whole project.

## How it fits together

1. `scanFile(path, text)` reads one file's labels, references, citations,
   includes, `\graphicspath` entries, packages, and BibTeX keys. Call it again
   only when that file changes.
2. `analyzeProject(files, paths, catalog)` combines the scans into a
   `LatexAnalysis`: the project's labels, citation keys, available commands,
   and problems.
3. `latexCompletion()` and `editorLanguage()` read the latest analysis.

Analysis can take a while on large projects, so run it in a Web Worker.
`LatexAnalyzer` manages the worker for you.

## The worker

The worker keeps a scan per file and answers each `AnalyzeRequest` with an
`AnalyzeResponse`:

```ts
// analysis.worker.ts
import {
  analyzeProject,
  type AnalyzeRequest,
  type AnalyzeResponse,
  scanFile,
} from "@texfolia/editor";
import { countWords, type WordEvent, wordEvents } from "@texfolia/latex-prose";

const files = new Map<string, ReturnType<typeof scanFile>>();
const words = new Map<string, WordEvent[]>();
// Package name → commands it defines, for completions.
const catalog: Record<string, string[]> = {};

self.onmessage = ({ data }: MessageEvent<AnalyzeRequest>) => {
  const paths = new Set(data.paths);
  for (const path of files.keys())
    if (!paths.has(path)) {
      files.delete(path);
      words.delete(path);
    }
  for (const [path, text] of data.updates) {
    files.set(path, scanFile(path, text));
    if (/\.(?:tex|ltx)$/i.test(path)) words.set(path, wordEvents(text));
  }
  const response: AnalyzeResponse = {
    revision: data.revision,
    analysis: analyzeProject(files, data.paths, catalog),
    words: countWords(words, data.main),
  };
  self.postMessage(response);
};
```

`catalog` maps package names to the commands they define. When a file loads a
package with `\usepackage`, its commands join the completions. Pass `{}` to
skip package commands.

## The analyzer

`LatexAnalyzer` sends the worker only the files that changed, waits 250 ms after
the last edit before sending, and drops answers to edits that have been
superseded. If the worker fails, the next request starts a new one.

```ts
import {
  emptyAnalysis,
  type LatexAnalysis,
  LatexAnalyzer,
} from "@texfolia/editor";

let analysis: LatexAnalysis = emptyAnalysis;
const analyzer = new LatexAnalyzer(
  () =>
    new Worker(new URL("./analysis.worker.ts", import.meta.url), {
      type: "module",
    }),
);

analyzer.open((result) => {
  analysis = result.analysis;
  // result.words is the project's word count.
});
analyzer.setProject(["main.tex", "refs.bib"], "main.tex");
analyzer.update("main.tex", mainText);
analyzer.update("refs.bib", bibText);

// Later: analyzer.close();
```

Call `setProject` when files are added, renamed, or removed, or when the main
file changes, and `update` whenever a file's text changes.

## Diagnostics and completions in the editor

Give each editor `editorLanguage()` with callbacks into your analysis:

```ts
import {
  editorLanguage,
  latexCompletion,
  projectProblemsChanged,
} from "@texfolia/editor";

const extensions = editorLanguage({
  filename: "chapters/intro.tex",
  completion: latexCompletion(() => analysis, projectPaths),
  getProblems: () =>
    analysis.problems.filter(
      (problem) => problem.path === "chapters/intro.tex",
    ),
  publishSyntax: (problems) => showInProblemsPanel(problems),
  addReference: (key) => openAddReferenceDialog(key),
  fixWithAi: ({ line, message }) => askAssistant(line, message),
});

// After a new analysis arrives, tell open editors to refresh their diagnostics:
view.dispatch({ effects: projectProblemsChanged.of() });
```

- `getProblems` returns the project problems for this file. They are shown as
  CodeMirror diagnostics.
- `publishSyntax` receives the file's syntax problems (unmatched environments,
  braces, and math) each time the linter runs, to show elsewhere.
- `addReference` and `fixWithAi` are optional quick fixes. Citation problems
  also offer the closest existing keys as quick fixes.

`latexCompletion(getAnalysis, paths)` completes citation keys in `\cite`-like
commands, labels in `\ref`, `\eqref`, `\autoref`, `\pageref`, and `\cref`, file
paths in `\input`, `\include`, and `\includegraphics`, and commands from loaded
packages.

## Problems

| Message                    | Severity | When                                                                   |
| -------------------------- | -------- | ---------------------------------------------------------------------- |
| Undefined label            | warning  | A `\ref`-like command names a label no file defines                    |
| Unknown citation           | warning  | A citation key is in no `.bib` file. Includes similar keys.            |
| Duplicate bibliography key | warning  | A key is defined twice, compared without case as BibTeX does           |
| Unused bibliography entry  | info     | No file cites the key, and nothing uses `\nocite{*}`                   |
| Project file was not found | warning  | `\input`, `\include`, `\includegraphics`, or a bibliography is missing |
| Unused image               | info     | No `\includegraphics` uses an image file                               |

File references follow the including file's folder, `\graphicspath`, and paths
without an extension. Paths with macros in them are skipped, because TeX expands
them.
