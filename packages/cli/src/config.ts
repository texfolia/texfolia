import { readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

import {
  type Config,
  CONFIG_FILENAME,
  type Diagnostic,
  parseConfig,
} from "@texfolia/latex";

/** A `texfolia.toml` that was read, or none found. */
export type LoadedConfig =
  | { path: string; config: Config; diagnostics: []; text: string }
  | { path: string; config: undefined; diagnostics: Diagnostic[] }
  | { path: undefined; config: Config; diagnostics: [] };

const none: LoadedConfig = { path: undefined, config: {}, diagnostics: [] };

async function readText(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

export function isMissing(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

/**
 * Finds the `texfolia.toml` that applies to files in a directory: the nearest
 * one in it or a parent. Each directory is looked up once.
 */
export class ConfigFinder {
  private directories = new Map<string, Promise<LoadedConfig>>();

  constructor(private cwd: string) {}

  /** Reads one config file, such as one named with `--config`. */
  async load(path: string): Promise<LoadedConfig> {
    const absolute = resolve(this.cwd, path);
    return this.parse(absolute, await readText(absolute));
  }

  private parse(absolute: string, text: string | undefined): LoadedConfig {
    const shown = relative(this.cwd, absolute) || absolute;
    if (text === undefined) {
      return {
        path: absolute,
        config: undefined,
        diagnostics: [
          {
            source: "config",
            code: "not-found",
            severity: "error",
            message: "Config file not found",
            path: shown,
            line: 1,
          },
        ],
      };
    }
    const { config, diagnostics } = parseConfig(text, shown);
    return config
      ? { path: absolute, config, diagnostics: [], text }
      : { path: absolute, config: undefined, diagnostics };
  }

  /** The config for files in `directory`. */
  find(directory: string): Promise<LoadedConfig> {
    const absolute = resolve(this.cwd, directory);
    let found = this.directories.get(absolute);
    if (!found) {
      found = (async () => {
        const path = join(absolute, CONFIG_FILENAME);
        const text = await readText(path);
        if (text !== undefined) return this.parse(path, text);
        const parent = dirname(absolute);
        return parent === absolute ? none : this.find(parent);
      })();
      this.directories.set(absolute, found);
    }
    return found;
  }
}
