# @texfolia/latex-prose

## 0.1.0-alpha.0

### Minor Changes

- dba6f9b: Add `@texfolia/latex-prose`, which extracts the prose of LaTeX documents with source ranges, for texcount-style word counts and spell checking.
- 75a89eb: Add `proseRuns` and `proseRunSource`: a check-mode document's prose as runs of plain text (paragraphs, headings, captions, list items, table cells) with a source map, for grammar checkers such as Harper. Math, citations and references become placeholders so sentences stay whole.
