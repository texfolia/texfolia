import { parseLatex, serializeLatex } from "@texfolia/rich-text/latex";
import { parseMarkdown, serializeMarkdown } from "@texfolia/rich-text/markdown";

import type { SourceFormat } from "./binding";

export const latexFormat: SourceFormat = {
  parse: (source, schema) => parseLatex(source, schema),
  serialize: serializeLatex,
};

export const markdownFormat: SourceFormat = {
  parse: (source, schema) => parseMarkdown(source, schema),
  serialize: serializeMarkdown,
};

/** Files the visual editor can open; other files stay in source mode. */
export function hasVisualMode(filename: string) {
  return /\.(?:tex|ltx)$/i.test(filename);
}
