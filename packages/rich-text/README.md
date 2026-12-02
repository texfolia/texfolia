# @texfolia/rich-text

Private. Converts LaTeX and Markdown source to ProseMirror documents and back,
with a source map from each node to its source range, for the visual editor.

- `./latex`: the Tiptap schema, `parseLatex` and `serializeLatex`.
- `./markdown`: the Tiptap schema, `parseMarkdown` and `serializeMarkdown`.
- `./source-map`: `SourceMap` and `SourceWriter`.

The Yjs binding that keeps a visual editor and its source in step stays in the
app. See [docs/architecture/web-packages.md](../../docs/architecture/web-packages.md).
