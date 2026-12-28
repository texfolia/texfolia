import * as v from "valibot";

import { editorKeymaps } from "#lib/editor/keymaps/keymaps.ts";
import { spellingLanguages } from "#lib/editor/spelling/languages.ts";
import { appearanceSchema } from "#lib/editor/themes/appearance.ts";
import { defaultAppearance } from "#lib/editor/themes/default-theme.ts";
import {
  agentAccessSchema,
  agentPermissionsSchema,
  riskBasedPermissions,
} from "#lib/projects/agent-settings.ts";

export const editorFontSizes = { min: 10, max: 24 } as const;
export const editorLintDelays = [0, 150, 300, 600, 1000] as const;
export const autoCompileDelays = [0, 1, 2, 5, 10] as const;
export const maxPersonalWords = 2000;
/** A word of the personal dictionary. */
export const personalWordSchema = v.pipe(
  v.string(),
  v.trim(),
  v.normalize("NFC"),
  v.regex(
    /^[\p{L}\p{M}'-]{1,64}$/u,
    "Use only letters, hyphens and apostrophes, without spaces.",
  ),
);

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
  words: v.pipe(v.array(personalWordSchema), v.maxLength(maxPersonalWords)),
  language: v.optional(v.picklist(spellingLanguages), "en-US"),
  grammar: v.optional(v.boolean(), true),
});

const aiSettingsSchema = v.object({
  defaultModel: v.string(),
  access: v.optional(agentAccessSchema, "risk"),
  permissions: v.optional(agentPermissionsSchema, riskBasedPermissions),
});
const defaultAiSettings = v.parse(aiSettingsSchema, { defaultModel: "" });

export const settingsSchema = v.object({
  editor: editorSettingsSchema,
  compile: compileSettingsSchema,
  spelling: v.optional(spellingSettingsSchema, {
    words: [],
    language: "en-US",
    grammar: true,
  }),
  appearance: v.optional(appearanceSchema, defaultAppearance),
  ai: v.optional(aiSettingsSchema, defaultAiSettings),
});

export const settingsPatchSchema = v.strictObject({
  editor: v.optional(v.partial(v.strictObject(editorSettingsSchema.entries))),
  compile: v.optional(v.partial(v.strictObject(compileSettingsSchema.entries))),
  spelling: v.optional(
    v.partial(v.strictObject(spellingSettingsSchema.entries)),
  ),
  appearance: v.optional(appearanceSchema),
  ai: v.optional(v.partial(v.strictObject(aiSettingsSchema.entries))),
});

export type SettingsPatch = v.InferOutput<typeof settingsPatchSchema>;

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
  ai: defaultAiSettings,
};

const recordSchema = v.record(v.string(), v.unknown());

export function parseSettings(raw: unknown): Settings {
  const parsed = v.safeParse(recordSchema, raw);
  const settings = parsed.success ? parsed.output : {};
  const section = <Key extends keyof Settings>(
    key: Key,
    schema: v.GenericSchema<unknown, Settings[Key]>,
  ): Settings[Key] => {
    const data = v.safeParse(recordSchema, settings[key]);
    const result = v.safeParse(schema, {
      ...defaultSettings[key],
      ...(data.success ? data.output : {}),
    });
    return result.success ? result.output : defaultSettings[key];
  };

  return {
    editor: section("editor", editorSettingsSchema),
    compile: section("compile", compileSettingsSchema),
    spelling: section("spelling", spellingSettingsSchema),
    appearance: section("appearance", appearanceSchema),
    ai: section("ai", settingsSchema.entries.ai),
  };
}
