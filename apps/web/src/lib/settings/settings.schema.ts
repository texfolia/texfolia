import * as v from "valibot";

import { editorKeymaps } from "#/lib/editor/keymaps/keymaps";
import { shortcutOverridesSchema } from "#/lib/shortcuts/shortcuts";
export { projectFormattingSchema as formatSettingsSchema } from "#/lib/projects";

const editorSettingsSchema = v.object({
  fontSize: v.pipe(v.number(), v.integer(), v.minValue(10), v.maxValue(24)),
  wrapLines: v.boolean(),
  keymap: v.optional(v.picklist(editorKeymaps), "default"),
  equationPreview: v.optional(v.boolean(), true),
});
export const autoCompileDelays = [0, 1, 2, 5] as const;
const compileSettingsSchema = v.object({
  onSave: v.boolean(),
  /** Seconds of editing inactivity before saving and compiling; 0 is off. */
  afterIdle: v.optional(v.picklist(autoCompileDelays), 0),
});
const personalWordPattern = /^[^\s\\{}$%]{1,64}$/u;
export const maxPersonalWords = 5000;
const spellingSettingsSchema = v.object({
  /** The personal dictionary, shared by every project in this browser. */
  words: v.pipe(
    v.array(v.pipe(v.string(), v.regex(personalWordPattern))),
    v.maxLength(maxPersonalWords),
  ),
});

/** Normalizes a word for the personal dictionary, or returns undefined. */
export function personalWord(word: string) {
  const normalized = word.normalize("NFC").trim();
  return personalWordPattern.test(normalized) ? normalized : undefined;
}

/** Adds a word to a sorted personal dictionary. */
export function addPersonalWord(words: readonly string[], word: string) {
  const next = personalWord(word);
  if (!next || words.includes(next) || words.length >= maxPersonalWords)
    return [...words];
  return [...words, next].sort((a, b) => a.localeCompare(b));
}

export const settingsSchema = v.object({
  editor: editorSettingsSchema,
  compile: compileSettingsSchema,
  /** Bindings that differ from the defaults. */
  shortcuts: v.optional(shortcutOverridesSchema, {}),
  spelling: v.optional(spellingSettingsSchema, { words: [] }),
});
export type Settings = v.InferOutput<typeof settingsSchema>;
export const defaultSettings: Settings = {
  editor: {
    fontSize: 13,
    wrapLines: true,
    keymap: "default",
    equationPreview: true,
  },
  compile: { onSave: true, afterIdle: 0 },
  shortcuts: {},
  spelling: { words: [] },
};

/**
 * Whether the personal dictionary accepts a word. Lowercase entries also
 * accept capitalized and uppercase forms, like Hunspell's own dictionaries.
 */
export function personalDictionaryHas(
  words: ReadonlySet<string>,
  word: string,
) {
  return words.has(word) || words.has(word.toLowerCase());
}
