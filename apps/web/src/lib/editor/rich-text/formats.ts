import { parseLatex } from "#lib/editor/rich-text/latex/parse.ts";
import {
  latexBlockSeparator,
  serializeLatex,
  serializeLatexBlock,
} from "#lib/editor/rich-text/latex/serialize.ts";
import {
  markdownBlockSeparator,
  parseMarkdown,
  serializeMarkdown,
  serializeMarkdownBlock,
} from "#lib/editor/rich-text/markdown/convert.ts";

import type { SourceFormat } from "./binding";
import type { VisualMode } from "./visual-mode";

export const latexFormat: SourceFormat = {
  parse: (source, schema) => parseLatex(source, schema),
  serialize: serializeLatex,
  serializeBlock: serializeLatexBlock,
  blockSeparator: latexBlockSeparator,
};

export const markdownFormat: SourceFormat = {
  parse: (source, schema) => parseMarkdown(source, schema),
  serialize: serializeMarkdown,
  serializeBlock: serializeMarkdownBlock,
  blockSeparator: markdownBlockSeparator,
  reparseLocalBlocks: true,
};

export function sourceFormatFor(mode: VisualMode): SourceFormat {
  return mode === "latex" ? latexFormat : markdownFormat;
}
