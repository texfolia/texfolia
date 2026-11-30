---
title: Highlighting
description: Style LaTeX and BibTeX with any CodeMirror theme.
---

The parsers tag their syntax nodes with `latexTags`. Each tag is a subtag of a
standard `@lezer/highlight` tag, so any CodeMirror theme highlights LaTeX with
no extra setup.

| Tag                     | Inherits from        | Marks                              |
| ----------------------- | -------------------- | ---------------------------------- |
| `latexTags.command`     | `tags.keyword`       | Command names, `\begin` and `\end` |
| `latexTags.environment` | `tags.className`     | Environment names                  |
| `latexTags.math`        | `tags.variableName`  | Inline and display math            |
| `latexTags.argument`    | `tags.string`        | Braced arguments                   |
| `latexTags.option`      | `tags.attributeName` | Optional `[…]` arguments           |
| `latexTags.bibField`    | `tags.propertyName`  | BibTeX field names                 |
| `latexTags.verbatim`    | `tags.monospace`     | `\verb` and verbatim environments  |

Comments, escaped characters, numbers, math operators, and brackets use the
standard tags (`tags.comment`, `tags.escape`, and so on). In BibTeX files, entry
types use `tags.keyword` and entry keys use `tags.labelName`.

`latexTags.key` (a subtag of `tags.propertyName`) is exported for your own
parsers or decorations; the built-in parsers don't apply it.

## Style LaTeX differently

To give LaTeX its own colors, target the specific tags in a `HighlightStyle`.
Rules for a specific tag take precedence over rules for the tag it inherits
from.

```ts
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { latex, latexTags } from "@texfolia/codemirror-lang-latex";

const latexStyle = HighlightStyle.define([
  { tag: latexTags.command, color: "#cf222e" },
  { tag: latexTags.environment, color: "#8250df", fontWeight: "bold" },
  { tag: latexTags.math, color: "#0550ae" },
  { tag: latexTags.verbatim, fontFamily: "monospace" },
]);

const extensions = [latex(), syntaxHighlighting(latexStyle)];
```

`latexHighlighting` and `bibtexHighlighting` are the `styleTags` prop sources
the parsers already use. You need them only to build your own parser
configuration.
