import {
  markdownBlockSeparator,
  parseMarkdown,
  serializeMarkdown,
  serializeMarkdownBlock,
} from "~/lib/rich-text/markdown/convert";

import type { SourceFormat } from "./binding";

export const markdownFormat: SourceFormat = {
  parse: (source, schema) => parseMarkdown(source, schema),
  serialize: serializeMarkdown,
  serializeBlock: serializeMarkdownBlock,
  blockSeparator: markdownBlockSeparator,
  reparseLocalBlocks: true,
};
