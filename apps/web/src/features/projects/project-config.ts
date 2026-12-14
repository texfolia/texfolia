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
  type CompileEngine,
  compileEngineSchema,
  defaultCompileEngine,
} from "~/features/compile/engines";
import {
  defaultFormatSettings,
  type FormatSettings,
} from "~/features/editor/latex/format";
import type { SpellingSettings } from "~/features/editor/spelling/languages";

/** A project's settings in effect, shared by everyone in it. */
export type ProjectSettings = {
  /** The chosen main document's path, or null for the default. */
  mainFile: string | null;
  engine: CompileEngine;
  spelling: SpellingSettings;
  formatting: FormatSettings;
};

/**
 * The settings texfolia.toml gives, over the defaults. A file that isn't valid
 * gives no config, so the defaults apply.
 */
export function projectSettings(config: Config | undefined): ProjectSettings {
  const engine = config?.compile?.engine;
  return {
    mainFile: config?.compile?.main ?? null,
    engine: v.is(compileEngineSchema, engine) ? engine : defaultCompileEngine,
    spelling: {
      language: config?.spelling?.language ?? "en-US",
      grammar: config?.spelling?.grammar ?? true,
    },
    formatting: { ...defaultFormatSettings, fmt: config?.fmt },
  };
}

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
