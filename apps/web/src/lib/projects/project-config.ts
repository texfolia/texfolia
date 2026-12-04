import {
  type CompileEngine,
  compileEngineSchema,
  defaultCompileEngine,
} from "@texfolia/contracts";
import {
  applyConfigEdit,
  type Config,
  CONFIG_FILENAME,
  type ConfigValue,
  editConfig,
} from "@texfolia/latex";
import { parseConfig } from "@texfolia/lint";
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
  if (legacy.mainFile) add(["compile", "main"], legacy.mainFile, null);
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

/**
 * texfolia.toml with the row's settings added, one key at a time. A value the
 * file can't hold, such as a main file outside the project, is left out. A
 * file that isn't valid gives undefined: it waits until someone fixes it.
 */
export function withLegacySettings(
  text: string,
  legacy: LegacyProjectSettings,
): string | undefined {
  const { config } = parseConfig(text);
  if (!config) return undefined;
  let next = text;
  for (const [path, value] of legacyConfigEntries(legacy, config)) {
    const candidate = applyConfigEdit(next, editConfig(next, path, value));
    if (parseConfig(candidate).config) next = candidate;
  }
  return next;
}

/** Whether the row still holds settings texfolia.toml doesn't. */
export const hasLegacySettings = (legacy: LegacyProjectSettings) =>
  (
    Object.keys(defaultLegacyProjectSettings) as (keyof LegacyProjectSettings)[]
  ).some((key) => legacy[key] !== defaultLegacyProjectSettings[key]);

/**
 * The parser's objection to setting one key of `text`, without the key's name
 * it starts with, or undefined when it has none. Mistakes elsewhere in the
 * file aren't this key's.
 */
export function configValueProblem(
  text: string,
  path: readonly string[],
  value: ConfigValue | undefined,
): string | undefined {
  let next: string;
  try {
    next = applyConfigEdit(text, editConfig(text, path, value));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const key = path.join(".");
  for (const diagnostic of parseConfig(next, CONFIG_FILENAME).diagnostics) {
    if (diagnostic.severity !== "error") continue;
    if (diagnostic.message.startsWith(`${key}: `))
      return diagnostic.message.slice(key.length + 2);
    if (diagnostic.message.startsWith(`${key}.`))
      return diagnostic.message.slice(diagnostic.message.indexOf(": ") + 2);
  }
}
