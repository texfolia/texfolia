import {
  latexBlockSeparator,
  parseLatex,
  serializeLatex,
  serializeLatexBlock,
} from "@texfolia/rich-text/latex";
import {
  markdownBlockSeparator,
  parseMarkdown,
  serializeMarkdown,
  serializeMarkdownBlock,
} from "@texfolia/rich-text/markdown";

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
