import { parseLatex } from "~/lib/rich-text/latex/parse";
import {
  latexBlockSeparator,
  serializeLatex,
  serializeLatexBlock,
} from "~/lib/rich-text/latex/serialize";
import {
  markdownBlockSeparator,
  parseMarkdown,
  serializeMarkdown,
  serializeMarkdownBlock,
} from "~/lib/rich-text/markdown/convert";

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
