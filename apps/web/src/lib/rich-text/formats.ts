import { parseLatex } from "#/lib/rich-text/latex/parse";
import {
  latexBlockSeparator,
  serializeLatex,
  serializeLatexBlock,
} from "#/lib/rich-text/latex/serialize";
import {
  markdownBlockSeparator,
  parseMarkdown,
  serializeMarkdown,
  serializeMarkdownBlock,
} from "#/lib/rich-text/markdown/convert";

import type { SourceFormat } from "./binding";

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
