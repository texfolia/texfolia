import type { SourceFormat } from "./binding";
import { parseLatex } from "./latex/parse";
import { serializeLatex } from "./latex/serialize";
import { parseMarkdown, serializeMarkdown } from "./markdown/convert";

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
