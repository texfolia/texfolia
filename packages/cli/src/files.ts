import { readdir, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

import { formatDiagnostic } from "@texfolia/latex";

import { isMissing, type LoadedConfig } from "./config.js";
import type { CliIO } from "./io.js";

const skippedDirectories = new Set(["node_modules"]);

/**
 * Every file under the paths given whose extension is listed, in a stable
 * order. Directories are searched, skipping hidden files and node_modules; a
 * file named directly is kept whatever its extension. Paths that can't be
 * read are added to `errors`.
 */
export async function collectFiles(
  io: CliIO,
  paths: readonly string[],
  extensions: readonly string[],
  errors: string[],
): Promise<string[]> {
  const files = new Set<string>();
  async function walk(directory: string) {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!skippedDirectories.has(entry.name)) await walk(path);
      } else if (entry.isFile() && extensions.includes(extname(path))) {
        files.add(path);
      }
    }
  }
  for (const path of paths) {
    const absolute = resolve(io.cwd, path);
    try {
      if ((await stat(absolute)).isDirectory()) await walk(absolute);
      else files.add(absolute);
    } catch (error) {
      errors.push(
        isMissing(error)
          ? `${path}: No such file or directory`
          : `${path}: ${errorMessage(error)}`,
      );
    }
  }
  return [...files];
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Writes the problems of every invalid config to stderr, once per file, and
 * returns whether there were any. Tools stop then: running with part of a
 * config would give different results than the editor.
 */
export function reportInvalidConfigs(
  io: CliIO,
  configs: readonly LoadedConfig[],
): boolean {
  const seen = new Set<string>();
  let found = false;
  for (const loaded of configs) {
    if (loaded.config || seen.has(loaded.path)) continue;
    seen.add(loaded.path);
    found = true;
    for (const diagnostic of loaded.diagnostics)
      io.stderr(`${formatDiagnostic(diagnostic)}\n`);
  }
  return found;
}
