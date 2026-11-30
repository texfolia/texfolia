---
title: API reference
description: Every export of @texfolia/editor.
---

## Language and diagnostics

### `editorLanguage(options: EditorLanguageOptions): Extension[]`

Language support for `options.filename`, a linter for syntax problems, and the
project problems from `getProblems`. See
[Project analysis](/developers/packages/editor/project-analysis/#diagnostics-and-completions-in-the-editor).

| `EditorLanguageOptions` field | Type                                 | Meaning                                             |
| ----------------------------- | ------------------------------------ | --------------------------------------------------- |
| `filename`                    | `string`                             | Chooses the language by extension                   |
| `completion`                  | `CompletionSource`                   | Completion source for LaTeX files                   |
| `getProblems`                 | `() => readonly LatexProblem[]`      | The project problems to show in this file           |
| `publishSyntax`               | `(problems: LatexProblem[]) => void` | Receives the file's syntax problems after each lint |
| `addReference`                | `(key: string) => void`              | Optional quick fix for unknown citation keys        |
| `fixWithAi`                   | `FixWithAi`                          | Optional quick fix for errors and warnings          |

`FixWithAi` is `(problem: { line: number; message: string }) => void`.

### `projectDiagnostics(state, problems, addReference?, fixWithAi?): Diagnostic[]`

Converts `LatexProblem`s into CodeMirror diagnostics for `state`, with quick
fixes. Problems whose range or line is outside the document are dropped.

### `projectProblemsChanged: StateEffectType<void>`

Dispatch `projectProblemsChanged.of()` to make the linter read `getProblems`
again.

## Project analysis

### `scanFile(path: string, text: string)`

Reads one `.tex`, `.ltx`, `.sty`, `.cls`, or `.bib` file's symbols. Other files
return an empty scan.

### `analyzeProject(files, paths, catalog): LatexAnalysis`

Combines scans. `files` maps paths to `scanFile` results, `paths` lists every
file in the project, and `catalog` maps package names to the commands they
define.

### `LatexAnalysis`

| Field       | Type             | Meaning                                                                |
| ----------- | ---------------- | ---------------------------------------------------------------------- |
| `labels`    | `string[]`       | Defined labels, sorted                                                 |
| `citations` | `string[]`       | Defined bibliography keys, sorted                                      |
| `commands`  | `string[]`       | Commands from loaded packages in `catalog`                             |
| `problems`  | `LatexProblem[]` | See [Problems](/developers/packages/editor/project-analysis/#problems) |

### `LatexProblem`

| Field         | Type                                     | Meaning                                          |
| ------------- | ---------------------------------------- | ------------------------------------------------ |
| `path`        | `string`                                 | The file                                         |
| `line`        | `number`                                 | 1-based line                                     |
| `message`     | `string`                                 | Text to show                                     |
| `severity`    | `"error" \| "warning" \| "info"`         |                                                  |
| `range`       | `{ from: number; to: number }`           | Offsets in the file, when known                  |
| `citation`    | `{ key: string; suggestions: string[] }` | For unknown citations, with similar defined keys |
| `unusedAsset` | `{ path: string }`                       | For unused images                                |

### `emptyAnalysis: LatexAnalysis`

An analysis with nothing in it, for use before the first result.

### `isIncludePath(command: string, path: string): boolean`

Whether `path` can be the argument of `\input`, `\include`, `\includegraphics`,
`\bibliography`, or `\addbibresource`.

### `class LatexAnalyzer`

Keeps one analysis worker up to date. See
[The analyzer](/developers/packages/editor/project-analysis/#the-analyzer).

| Member                                          | Meaning                                                    |
| ----------------------------------------------- | ---------------------------------------------------------- |
| `new LatexAnalyzer(createWorker: () => Worker)` |                                                            |
| `open(onResult)`                                | Starts answering with `AnalyzeResponse`s                   |
| `setProject(paths, main)`                       | Sets the project's files and main file                     |
| `update(path, text)`                            | Records a file's new text; sent after 250 ms without edits |
| `close()`                                       | Stops the worker                                           |
| `revision.current`                              | Counts text changes                                        |

### `AnalyzeRequest`, `AnalyzeResponse`

The worker's messages. A request has `revision`, `paths`, an optional `main`,
and `updates` as `[path, text]` pairs. A response has `revision`, `analysis`,
and `words`, a `WordCount` from `@texfolia/latex-prose`.

## Completion

### `latexCompletion(getAnalysis: () => LatexAnalysis, paths: readonly string[]): CompletionSource`

Completes citation keys, labels, file paths, and package commands. Returns up to
100 options.

## Commands

### `toggleLatexCommand(command: "textbf" | "textit" | "underline"): StateCommand`

### `applyLatexHeading(command: (typeof headingCommands)[number]): StateCommand`

### `headingCommands`

`["", "section", "subsection", "subsubsection", "paragraph", "subparagraph", "subparagraph*"]`

### `insertLatexSymbol(symbol: LatexSymbol): StateCommand`

### `addLatexPackage(packageName: string): StateCommand`

### `insertLatexTable(latex: string): StateCommand`

Inserts a table in one undoable change, indented to match the line.

## Symbols and packages

### `latexSymbols: LatexSymbol[]`

Each `LatexSymbol` has `name`, `command`, `glyph`, `category`, `package`
(`null` when none is needed), and `keywords`.

### `searchLatexSymbols(query: string): LatexSymbol[]`

Symbols whose name, command, category, or keywords contain every word of the
query.

### `latexPreamble(text: string): { packages: Set<string>; insertAt: number }`

### `packageInsertion(source: string, packageName: string): { from: number; insert: string } | null`

## Tables

### `tableToLatex(input: TableInput, options?: TableOptions): TableResult | null`

`TableInput` is `{ html?: string | null; text?: string | null }`. `TableResult`
has `latex`, the `packages` it needs, `rows`, and `columns`.

### `escapeLatexCell(text: string): string`

## Figures and tables

### `figureSnippet(options?: FigureOptions): LatexSnippet`

### `tableSnippet(options: TableSnippetOptions): LatexSnippet`

`LatexSnippet` is `{ text: string; cursor: number; packages: string[] }`.

### `insertLatexSnippet(snippet: LatexSnippet): StateCommand`

Replaces the main selection in one undoable change, on lines of its own and
indented to match the line, and leaves the cursor at `snippet.cursor`.

### `graphicsPath(imagePath: string, mainPath?: string): string`

### `labelFromCaption(prefix: "fig" | "tab", caption: string): string`

### `uniqueLabel(label: string, taken: Iterable<string>): string`

### `latexCaption(caption: string): string`

### `captionProblem(caption: string): string | undefined`

### `validLabel(label: string): boolean`

### `validLength(width: string): boolean`

### `validFloatPlacement(placement: string, starred?: boolean): boolean`

`defaultFloatPlacement` is `"htbp"` and `defaultFigureWidth` is `"0.8\linewidth"`.

## Outline

### `projectOutline(sources: ReadonlyMap<string, string>, root: string | undefined): OutlineEntry[]`

`OutlineEntry` has `path`, `line`, `title`, `level`, and `children`.

## Math

### `findMathRanges(state: EditorState, from?: number, to?: number): MathRange[]`

### `mathRangeAt(state: EditorState, pos: number, options?: { strict?: boolean }): MathRange | null`

### `MathRange`

| Field         | Type            | Meaning                                                                         |
| ------------- | --------------- | ------------------------------------------------------------------------------- |
| `from`, `to`  | `number`        | Offsets, including delimiters                                                   |
| `displayMode` | `boolean`       | Whether to render as display math                                               |
| `delimiter`   | `MathDelimiter` | `"$"`, `"\\("`, `"$$"`, `"\\["`, or `"environment"`                             |
| `environment` | `string`        | The environment's name, such as `align*`                                        |
| `tex`         | `string`        | The body for delimited math, or the whole environment for `equation` and others |

### `extractLatexMacros(source: string): LatexMacroMap`

`LatexMacroMap` is `Record<string, string>`, from macro name to definition.

## BibTeX

### `parseReferenceId(input: string): ReferenceId | null`

`ReferenceId` is `{ kind: "doi" | "arxiv" | "isbn"; id: string }`.

### `bibEntryKeys(source: string): BibEntryKey[]`

`BibEntryKey` is `{ key: string; from: number; to: number }`. Skips
`@comment`, `@string`, and `@preamble`.

### `setEntryKey(entry: string, key: string): string`

### `uniqueEntryKey(key: string, existing: Iterable<string>): string`

### `validEntryKey(key: string): boolean`

### `entryAppendix(source: string, entry: string): string`

### `similarKeys(key: string, keys: readonly string[], count = 3): string[]`

### `newBibFile: "references.bib"`

## Formatting

### `formatChanges(source: string, formatted: string): FormatChange[]`

`FormatChange` is `{ from: number; to: number; insert: string }`.

### `defaultFormatSettings: FormatSettings`

`FormatSettings` is `{ indent: number; wrap: boolean; width: number }`.

### `FormatRequest`, `FormatResponse`

Message types for running a formatter in a worker. A request has `id`,
`source`, and `settings`. A response has `id` and either `changes` or `error`.
