import * as v from "valibot";

import { editorKeymaps } from "#lib/editor/keymaps/keymaps.ts";
import { spellingLanguages } from "#lib/editor/spelling/languages.ts";
import {
  appearanceSchema,
  defaultAppearance,
} from "#lib/editor/themes/appearance.ts";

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
  lintDelay: v.optional(v.picklist(editorLintDelays), 150),
});

const compileSettingsSchema = v.object({
  onSave: v.boolean(),
  fastPreview: v.optional(v.boolean(), true),
  afterIdle: v.optional(v.picklist(autoCompileDelays), 0),
});

const spellingSettingsSchema = v.object({
  words: v.pipe(
    v.array(v.pipe(v.string(), v.regex(personalWordPattern))),
    v.maxLength(maxPersonalWords),
  ),
  language: v.optional(v.picklist(spellingLanguages), "en-US"),
  grammar: v.optional(v.boolean(), true),
});

export function personalWord(word: string) {
  const normalized = word.normalize("NFC").trim();
  return personalWordPattern.test(normalized) ? normalized : undefined;
}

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

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

export function parseSettings(raw: unknown): Settings {
  const obj = asObject(raw);
  const editor = asObject(obj.editor);
  const compile = asObject(obj.compile);
  const spelling = asObject(obj.spelling);
  const appearance = asObject(obj.appearance);

  const merged = {
    editor: {
      ...defaultSettings.editor,
      ...editor,
      ...(typeof editor.fontSize === "number"
        ? { fontSize: Math.round(editor.fontSize) }
        : {}),
    },
    compile: {
      ...defaultSettings.compile,
      ...compile,
    },
    spelling: {
      ...defaultSettings.spelling,
      ...spelling,
    },
    appearance: {
      ...defaultSettings.appearance,
      ...appearance,
    },
  };

  const parsed = v.safeParse(settingsSchema, merged);
  if (parsed.success) return parsed.output;

  const editorParsed = v.safeParse(editorSettingsSchema, merged.editor);
  const compileParsed = v.safeParse(compileSettingsSchema, merged.compile);
  const spellingParsed = v.safeParse(spellingSettingsSchema, merged.spelling);
  const appearanceParsed = v.safeParse(appearanceSchema, merged.appearance);

  return {
    editor: editorParsed.success ? editorParsed.output : defaultSettings.editor,
    compile: compileParsed.success
      ? compileParsed.output
      : defaultSettings.compile,
    spelling: spellingParsed.success
      ? spellingParsed.output
      : defaultSettings.spelling,
    appearance: appearanceParsed.success
      ? appearanceParsed.output
      : defaultSettings.appearance,
  };
}

export function personalDictionaryHas(
  words: ReadonlySet<string>,
  word: string,
) {
  return words.has(word) || words.has(word.toLowerCase());
}
