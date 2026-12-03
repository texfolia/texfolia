import {
  type CompileEngine,
  compileEngineSchema,
  defaultCompileEngine,
} from "@texfolia/contracts";
import {
  type Config,
  type ConfigValue,
  isRelativeConfigPath,
} from "@texfolia/latex";
import * as v from "valibot";

import {
  defaultFormatSettings,
  type FormatSettings,
} from "#/lib/editor/latex/format";
import {
  type SpellingSettings,
  storedSpellingLanguage,
} from "#/lib/editor/spelling/languages";

/**
 * Settings projects kept on their database row before texfolia.toml held
 * them. Each is a default under the file until `legacyConfigEntries` has moved
 * it there, after which the row holds the defaults.
 */
export type LegacyProjectSettings = {
  formatIndent: number;
  formatWrap: boolean;
  formatWidth: number;
  spellcheckLanguage: string;
  grammarCheck: boolean;
  mainFile: string | null;
  engine: CompileEngine;
};

export const defaultLegacyProjectSettings: LegacyProjectSettings = {
  formatIndent: defaultFormatSettings.indent,
  formatWrap: defaultFormatSettings.wrap,
  formatWidth: defaultFormatSettings.width,
  spellcheckLanguage: "en-US",
  grammarCheck: true,
  mainFile: null,
  engine: defaultCompileEngine,
};

/** A project's settings in effect, shared by everyone in it. */
export type ProjectSettings = {
  /** The chosen main document's path, or null for the default. */
  mainFile: string | null;
  engine: CompileEngine;
  spelling: SpellingSettings;
  formatting: FormatSettings;
};

/**
 * The settings texfolia.toml gives, over what the project's row still holds.
 * A file that isn't valid gives no config, so the rest applies.
 */
export function projectSettings(
  config: Config | undefined,
  legacy: LegacyProjectSettings = defaultLegacyProjectSettings,
): ProjectSettings {
  const engine = config?.compile?.engine;
  return {
    mainFile: config?.compile?.main ?? legacy.mainFile,
    engine: v.is(compileEngineSchema, engine) ? engine : legacy.engine,
    spelling: {
      language:
        config?.spelling?.language ??
        storedSpellingLanguage(legacy.spellcheckLanguage),
      grammar: config?.spelling?.grammar ?? legacy.grammarCheck,
    },
    formatting: {
      indent: legacy.formatIndent,
      wrap: legacy.formatWrap,
      width: legacy.formatWidth,
      fmt: config?.fmt,
    },
  };
}

/**
 * The keys texfolia.toml needs to hold what the project's row says, leaving
 * out keys the file already sets: those were already overriding the row.
 */
export function legacyConfigEntries(
  legacy: LegacyProjectSettings,
  config: Config,
): [path: [string, string], value: ConfigValue][] {
  const entries: [[string, string], ConfigValue][] = [];
  const add = (
    path: [string, string],
    value: ConfigValue,
    fallback: unknown,
  ) => {
    const [table, key] = path;
    const current = (
      config as Record<string, Record<string, unknown> | undefined>
    )[table]?.[key];
    if (value !== fallback && current === undefined)
      entries.push([path, value]);
  };
  const defaults = defaultLegacyProjectSettings;
  if (legacy.mainFile && isRelativeConfigPath(legacy.mainFile))
    add(["compile", "main"], legacy.mainFile, null);
  add(["compile", "engine"], legacy.engine, defaults.engine);
  add(["fmt", "tabsize"], legacy.formatIndent, defaults.formatIndent);
  add(["fmt", "wrap"], legacy.formatWrap, defaults.formatWrap);
  add(["fmt", "wraplen"], legacy.formatWidth, defaults.formatWidth);
  add(
    ["spelling", "language"],
    storedSpellingLanguage(legacy.spellcheckLanguage),
    defaults.spellcheckLanguage,
  );
  add(["spelling", "grammar"], legacy.grammarCheck, defaults.grammarCheck);
  return entries;
}

/** Whether the row still holds settings texfolia.toml doesn't. */
export const hasLegacySettings = (legacy: LegacyProjectSettings) =>
  (
    Object.keys(defaultLegacyProjectSettings) as (keyof LegacyProjectSettings)[]
  ).some((key) => legacy[key] !== defaultLegacyProjectSettings[key]);
