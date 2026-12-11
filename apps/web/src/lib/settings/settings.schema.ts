import * as v from "valibot";

import {
  appearanceSchema,
  defaultAppearance,
} from "#/lib/editor/themes/appearance";
import {
  autoCompileDelays,
  editorFontSizes,
  editorKeymaps,
  editorLintDelays,
  maxPersonalWords,
  personalWordPattern,
  settingsDocumentSchema,
  type ThemeId,
} from "#/lib/settings/settings-documents";
import {
  shortcutIds,
  shortcutOverridesSchema,
} from "#/lib/shortcuts/shortcuts";

import type { AccountDocumentId } from "./account-documents";

export { autoCompileDelays, editorLintDelays, maxPersonalWords };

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
  appearance: v.optional(appearanceSchema, defaultAppearance),
});
export type Settings = v.InferOutput<typeof settingsSchema>;
export const defaultSettings: Settings = {
  editor: {
    fontSize: 13,
    wrapLines: true,
    keymap: "default",
    equationPreview: true,
    // Lints when typing pauses: a full lint per keystroke costs time in long files.
    lintDelay: 150,
  },
  compile: { onSave: true, fastPreview: true, afterIdle: 0 },
  shortcuts: {},
  spelling: { words: [] },
  appearance: defaultAppearance,
};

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

const settingsEntries = settingsDocumentSchema.pipe[0].entries;
type SettingsKey = Exclude<keyof typeof settingsEntries, "$schema">;
const settingsKeys = Object.keys(settingsEntries).filter(
  (key): key is SettingsKey => key !== "$schema",
);

function settingsPath(settings: Settings, key: SettingsKey): unknown {
  switch (key) {
    case "appearance.theme":
      return settings.appearance.selection.kind === "system"
        ? "system"
        : settings.appearance.selection.id;
    case "appearance.pdfMode":
      return settings.appearance.pdfMode;
    case "editor.fontSize":
    case "editor.wrapLines":
    case "editor.keymap":
    case "editor.equationPreview":
    case "editor.lintDelay":
      return settings.editor[key.slice(7) as keyof Settings["editor"]];
    case "compile.onSave":
    case "compile.fastPreview":
    case "compile.afterIdle":
      return settings.compile[key.slice(8) as keyof Settings["compile"]];
    case "spelling.words":
      return settings.spelling.words;
  }
}

function withPath(settings: Settings, key: SettingsKey, value: never) {
  switch (key) {
    case "appearance.theme":
      settings.appearance = {
        ...settings.appearance,
        selection:
          value === "system"
            ? { kind: "system" }
            : { kind: "theme", id: value as ThemeId },
      };
      break;
    case "appearance.pdfMode":
      settings.appearance = { ...settings.appearance, pdfMode: value };
      break;
    case "editor.fontSize":
    case "editor.wrapLines":
    case "editor.keymap":
    case "editor.equationPreview":
    case "editor.lintDelay":
      settings.editor = { ...settings.editor, [key.slice(7)]: value };
      break;
    case "compile.onSave":
    case "compile.fastPreview":
    case "compile.afterIdle":
      settings.compile = { ...settings.compile, [key.slice(8)]: value };
      break;
    case "spelling.words":
      settings.spelling = { words: value };
      break;
  }
}

/** A problem in settings.json or keybindings.json, for the JSON view. */
export type DocumentProblem = { key: string; message: string };

/**
 * Reads settings.json and keybindings.json over the defaults. Valid entries
 * apply even while others are invalid; those are reported and ignored.
 */
export function settingsFromDocuments(
  settingsText: string,
  keybindingsText: string,
) {
  const settings: Settings = structuredClone(defaultSettings);
  const problems: Record<AccountDocumentId, DocumentProblem[]> = {
    settings: [],
    keybindings: [],
  };
  const read = (id: AccountDocumentId, text: string) => {
    try {
      const value: unknown = JSON.parse(text);
      if (value && typeof value === "object" && !Array.isArray(value))
        return value as Record<string, unknown>;
      problems[id].push({ key: "", message: "Expected a JSON object." });
    } catch (error) {
      problems[id].push({
        key: "",
        message: error instanceof Error ? error.message : "Invalid JSON.",
      });
    }
    return undefined;
  };
  const document = read("settings", settingsText) ?? {};
  for (const [key, value] of Object.entries(document)) {
    if (key === "$schema") continue;
    if (!(settingsKeys as string[]).includes(key)) {
      problems.settings.push({ key, message: `Unknown setting "${key}".` });
      continue;
    }
    const parsed = v.safeParse(settingsEntries[key as SettingsKey], value);
    if (parsed.success && parsed.output !== undefined)
      withPath(settings, key as SettingsKey, parsed.output as never);
    else
      problems.settings.push({
        key,
        message: parsed.success
          ? `"${key}" has no value.`
          : (parsed.issues[0]?.message ?? `Invalid "${key}".`),
      });
  }
  const bindings = read("keybindings", keybindingsText) ?? {};
  for (const [key, value] of Object.entries(bindings)) {
    if (key === "$schema") continue;
    const parsed = v.safeParse(shortcutOverridesSchema, { [key]: value });
    if (parsed.success) Object.assign(settings.shortcuts, parsed.output);
    else
      problems.keybindings.push({
        key,
        message: (shortcutIds as readonly string[]).includes(key)
          ? (parsed.issues[0]?.message ?? `Invalid binding for "${key}".`)
          : `Unknown action "${key}".`,
      });
  }
  return { settings, problems };
}

/** settings.json for these settings: only values that differ from defaults. */
export function settingsDocument(
  settings: Settings,
  previous: Readonly<Record<string, unknown>> = {},
) {
  const document: Record<string, unknown> = {};
  if (previous.$schema !== undefined) document.$schema = previous.$schema;
  for (const key of settingsKeys) {
    const value = settingsPath(settings, key);
    if (
      JSON.stringify(value) !==
      JSON.stringify(settingsPath(defaultSettings, key))
    )
      document[key] = value;
  }
  return document;
}

/** keybindings.json for these overrides. */
export function keybindingsDocument(
  overrides: Settings["shortcuts"],
  previous: Readonly<Record<string, unknown>> = {},
) {
  return {
    ...(previous.$schema !== undefined && { $schema: previous.$schema }),
    ...overrides,
  };
}
