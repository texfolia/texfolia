---
title: Commands and helpers
description: Formatting commands, symbols, packages, tables, figures, outline, math, and BibTeX.
---

Functions that return a `StateCommand` can be bound to keys, run from a toolbar,
or called directly with an `EditorView`. The symbol, package, and table
commands return `false` without changing anything in a read-only editor. The
formatting commands don't check, so leave them out of read-only editors.

## Formatting

- `toggleLatexCommand("textbf" | "textit" | "underline")` wraps each selection in
  the command, or unwraps it if it's already wrapped.
- `applyLatexHeading(command)` turns the selected lines into headings, or plain
  text with `""`. `headingCommands` lists the choices: `""`, `section`,
  `subsection`, `subsubsection`, `paragraph`, `subparagraph`, and
  `subparagraph*`.

```ts
import { keymap } from "@codemirror/view";
import { applyLatexHeading, toggleLatexCommand } from "@texfolia/editor";

const formattingKeys = keymap.of([
  { key: "Mod-b", run: toggleLatexCommand("textbf") },
  { key: "Mod-i", run: toggleLatexCommand("textit") },
  { key: "Mod-Alt-1", run: applyLatexHeading("section") },
]);
```

## Symbols and packages

`latexSymbols` is a catalog of symbols with each one's name, command, glyph,
category, package, and keywords. `searchLatexSymbols(query)` filters it.

`insertLatexSymbol(symbol)` inserts a symbol's command. If the symbol needs a
package, `addLatexPackage(name)` adds `\usepackage{name}` to the preamble unless
it's already loaded:

```ts
import {
  addLatexPackage,
  insertLatexSymbol,
  searchLatexSymbols,
} from "@texfolia/editor";

const [symbol] = searchLatexSymbols("right arrow");
if (symbol) {
  insertLatexSymbol(symbol)(view);
  if (symbol.package) addLatexPackage(symbol.package)(view);
}
```

`latexPreamble(text)` returns the packages a document loads and where a new
`\usepackage` belongs. `packageInsertion(text, name)` returns that change without
applying it.

## Tables from spreadsheets

`tableToLatex({ html, text }, options)` converts a table copied from Excel or
Google Sheets into a `tabular`. It prefers the clipboard's HTML, keeping bold
text, merged cells, header rows, and alignment, and falls back to tab-separated text. It
returns `null` unless the input has at least two rows and two columns.

```ts
import {
  addLatexPackage,
  insertLatexTable,
  tableToLatex,
} from "@texfolia/editor";

view.dom.addEventListener("paste", (event) => {
  const result = tableToLatex({
    html: event.clipboardData?.getData("text/html"),
    text: event.clipboardData?.getData("text/plain"),
  });
  if (!result) return;
  event.preventDefault();
  insertLatexTable(result.latex)(view);
  for (const name of result.packages) addLatexPackage(name)(view);
});
```

| Option   | Default      | Meaning                                    |
| -------- | ------------ | ------------------------------------------ |
| `rules`  | `"booktabs"` | `"booktabs"` or `"hline"` horizontal rules |
| `indent` | `"  "`       | Indentation inside the `tabular`           |
| `float`  | `false`      | Wrap the `tabular` in a `table` float      |

`escapeLatexCell(text)` escapes one cell's special characters.

## Figures and tables

`figureSnippet(options)` and `tableSnippet(options)` build `figure` and `table`
environments. Each returns a `LatexSnippet`: the `text`, the `cursor` offset
where typing continues, and the `packages` it needs. `insertLatexSnippet(snippet)`
inserts one in a single undoable change, on lines of its own and indented to
match the line.

```ts
import {
  insertLatexSnippet,
  labelFromCaption,
  tableSnippet,
  uniqueLabel,
} from "@texfolia/editor";

const label = uniqueLabel(labelFromCaption("tab", "Results"), knownLabels);
const snippet = tableSnippet({
  rows: 3,
  columns: 4,
  caption: "Results",
  label,
});
insertLatexSnippet(snippet)(view);
// Suggest snippet.packages, such as booktabs, rather than adding them.
```

| Option      | Applies to | Default         | Meaning                                         |
| ----------- | ---------- | --------------- | ----------------------------------------------- |
| `caption`   | Both       | none            | Escaped outside `$…$`; omitted when empty       |
| `label`     | Both       | none            | Omitted when empty                              |
| `placement` | Both       | `"htbp"`        | `""` for none; `"H"` adds `float`               |
| `starred`   | Both       | `false`         | `figure*` or `table*`                           |
| `centering` | Both       | `true`          | Adds `\centering`                               |
| `indent`    | Both       | `"  "`          | Indentation inside the environment              |
| `path`      | Figure     | none            | Empty leaves the cursor in `\includegraphics{}` |
| `width`     | Figure     | `0.8\linewidth` | Empty keeps the natural size                    |
| `rows`      | Table      | required        | Rows, including the header                      |
| `columns`   | Table      | required        | Columns                                         |
| `header`    | Table      | `true`          | Rules off the first row                         |
| `align`     | Table      | `"l"`           | `"l"`, `"c"`, or `"r"` for every column         |
| `rules`     | Table      | `"booktabs"`    | `"booktabs"` or `"hline"`                       |

`graphicsPath(imagePath, mainPath)` turns a project path into the path
`\includegraphics` needs from the main file's folder. `labelFromCaption`,
`uniqueLabel`, `validLabel`, `validLength`, `validFloatPlacement`,
`latexCaption`, and `captionProblem` check and build the form's fields.

## Outline

`projectOutline(sources, root)` returns the sections of a project, starting at
its main file and following `\input` and `\include`. Each entry has its file,
line, title, level (0 for `\part` to 6 for `\subparagraph`), and children.
Comments and verbatim text are skipped, and include cycles are stopped.

## Math

- `findMathRanges(state, from?, to?)` lists the formulas in a range: inline math,
  display math, and math environments. Environments nested in another formula,
  such as `cases`, are part of it.
- `mathRangeAt(state, pos, { strict })` returns the formula at a position. With
  `strict`, a cursor right at its edge doesn't count, which suits previews that
  follow the cursor.

Each range has its offsets, its delimiter, whether it's display math, and `tex`,
the source to pass to a renderer such as KaTeX or MathJax.
`extractLatexMacros(source)` returns the document's `\newcommand`,
`\renewcommand`, `\providecommand`, and `\DeclareMathOperator` definitions, in
the form those renderers take as macros.

## BibTeX

- `parseReferenceId(input)` recognizes a DOI, arXiv ID, or ISBN, including the
  usual URL forms, and returns its kind and normalized ID.
- `bibEntryKeys(source)` lists the entry keys in a `.bib` file, with their
  offsets.
- `setEntryKey(entry, key)` replaces an entry's key. `uniqueEntryKey(key,
existing)` adds `a`, `b`, … to a key that's taken, comparing without case as
  BibTeX does. `validEntryKey(key)` checks for characters BibTeX doesn't allow.
- `entryAppendix(source, entry)` is the text to append so the entry follows a
  blank line.
- `similarKeys(key, keys, count?)` returns the defined keys closest to a
  misspelled one.
- `newBibFile` is the file name for a project's first bibliography,
  `references.bib`.

## Applying a formatter's output

`formatChanges(source, formatted)` turns a formatter's output, such as
[`@texfolia/tex-fmt`](/developers/packages/tex-fmt/)'s, into small changes, so
the cursor, selections, and collaborators' edits survive formatting:

```ts
import { formatChanges } from "@texfolia/editor";
import { formatLatex } from "@texfolia/tex-fmt";

const source = view.state.doc.toString();
const { output } = await formatLatex(source, { tabsize: 2, wraplen: 80 });
view.dispatch({ changes: formatChanges(source, output) });
```

It throws when the two texts differ too much to compare safely.
`defaultFormatSettings` is `{ indent: 2, wrap: true, width: 80 }`.
