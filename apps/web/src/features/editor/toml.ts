import type { CompletionSource } from "@codemirror/autocomplete";
import { StreamLanguage } from "@codemirror/language";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import schema from "@texfolia/latex/schemas/texfolia.schema.json";

export const tomlLanguage = StreamLanguage.define(toml);

type Property = { description?: string; type?: string; enum?: string[] };
const tables = new Map<string, Record<string, Property>>(
  Object.entries(schema.properties).map(([name, table]) => [
    name,
    table.properties,
  ]),
);
tables.set("lint.rules", schema.properties.lint.properties.rules.properties);

export const configCompletion: CompletionSource = (context) => {
  const { state, pos } = context;
  const line = state.doc.lineAt(pos);
  const before = state.sliceDoc(line.from, pos);
  const header = /^\s*\[([\w.-]*)$/.exec(before);
  if (header) {
    return {
      from: pos - header[1]!.length,
      options: Array.from(tables.keys(), (label) => ({
        label,
        type: "namespace",
        apply: line.text[pos - line.from] === "]" ? label : `${label}]`,
      })),
    };
  }

  const key = /^\s*([\w-]*)$/.exec(before);
  const value = /^\s*([\w-]+)\s*=\s*(["']?)([\w-]*)$/.exec(before);
  if (!key && !value) return null;
  for (let n = line.number - 1; n > 0; n--) {
    const section = /^\s*\[([\w.-]+)\]/.exec(state.doc.line(n).text);
    if (!section) continue;
    const properties = tables.get(section[1]!);
    if (!properties) return null;
    if (key) {
      if (!key[1] && !context.explicit) return null;
      return {
        from: pos - key[1]!.length,
        options: Object.entries(properties).map(([label, property]) => ({
          label,
          type: "property",
          info: property.description,
          apply: /^\s*=/.test(state.sliceDoc(pos, line.to))
            ? label
            : `${label} = `,
        })),
      };
    }
    if (!value) return null;
    const property = properties[value[1]!];
    const choices =
      property?.type === "boolean" ? ["true", "false"] : property?.enum;
    if (!choices) return null;
    const quote = value[2];
    return {
      from: pos - value[3]!.length,
      options: choices.map((label) => ({
        label,
        type: "constant",
        apply: quote
          ? label + (line.text[pos - line.from] === quote ? "" : quote)
          : property?.type === "boolean"
            ? label
            : JSON.stringify(label),
      })),
    };
  }
  return null;
};
