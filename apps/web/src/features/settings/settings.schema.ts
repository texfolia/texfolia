import * as v from "valibot";

import { editorKeymaps } from "#/features/editor/keymaps/keymaps";
import { spellingLanguages } from "#/features/editor/spelling/languages";
import {
  appearanceSchema,
  defaultAppearance,
} from "#/features/editor/themes/appearance";

export const editorFontSizes = { min: 10, max: 24 } as const;
export const editorLintDelays = [0, 150, 300, 600, 1000] as const;
export const autoCompileDelays = [0, 1, 2, 5, 10] as const;
export const maxPersonalWords = 2000;
const personalWordPattern = /^[\p{L}\p{M}'-]{1,64}$/u;

const editorSettingsSchema = v.object({
  fontSize: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(editorFontSizes.min),
    v.maxValue(editorFontSizes.max),
  ),
  wrapLines: v.boolean(),
  keymap: v.optional(v.picklist(editorKeymaps), "default"),
  equationPreview: v.optional(v.boolean(), true),
  /** Milliseconds to wait after typing before updating lint diagnostics; 0 is none. */
  lintDelay: v.optional(v.picklist(editorLintDelays), 150),
});

const compileSettingsSchema = v.object({
  onSave: v.boolean(),
  /** Stream a fast single-pass preview PDF and finalize references in the background. */
  fastPreview: v.optional(v.boolean(), true),
  /** Seconds of editing inactivity before saving and compiling; 0 is off. */
  afterIdle: v.optional(v.picklist(autoCompileDelays), 0),
});

const spellingSettingsSchema = v.object({
  words: v.pipe(
    v.array(v.pipe(v.string(), v.regex(personalWordPattern))),
    v.maxLength(maxPersonalWords),
  ),
  // Defaults for projects whose texfolia.toml doesn't set [spelling].
  language: v.optional(v.picklist(spellingLanguages), "en-US"),
  grammar: v.optional(v.boolean(), true),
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
  spelling: v.optional(spellingSettingsSchema, {
    words: [],
    language: "en-US",
    grammar: true,
  }),
  appearance: v.optional(appearanceSchema, defaultAppearance),
});

export type Settings = v.InferOutput<typeof settingsSchema>;

export const defaultSettings: Settings = {
  editor: {
    fontSize: 13,
    wrapLines: true,
    keymap: "default",
    equationPreview: true,
    lintDelay: 150,
  },
  compile: { onSave: true, fastPreview: true, afterIdle: 0 },
  spelling: { words: [], language: "en-US", grammar: true },
  appearance: defaultAppearance,
};

export function parseSettings(raw: unknown): Settings {
  const parsed = v.safeParse(settingsSchema, raw);
  return parsed.success ? parsed.output : defaultSettings;
}

/**
 * Whether the personal dictionary accepts a word. Lowercase entries also
 * accept capitalized and uppercase forms.
 */
export function personalDictionaryHas(
  words: ReadonlySet<string>,
  word: string,
) {
  return words.has(word) || words.has(word.toLowerCase());
}
