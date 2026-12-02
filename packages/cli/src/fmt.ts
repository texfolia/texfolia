import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";

import { type Diagnostic, formatDiagnostic } from "@texfolia/latex";
import { formatLatex, texFmtOptionsFromConfig } from "@texfolia/tex-fmt";

import { ConfigFinder, isMissing, type LoadedConfig } from "./config.js";
import type { CliIO } from "./io.js";

/** The files tex-fmt formats when it searches a directory. */
export const FMT_EXTENSIONS: readonly string[] = [
  ".tex",
  ".bib",
  ".sty",
  ".cls",
];

export type FmtOptions = {
  /** Report files that would change instead of writing them. */
  check?: boolean;
  /** Format standard input to standard output. */
  stdin?: boolean;
  /** A config file to use instead of the nearest `texfolia.toml`. */
  config?: string;
  /** Leave out tex-fmt's warnings. */
  quiet?: boolean;
};

/** Exit codes: formatted, `--check` found changes, or something failed. */
export const EXIT = { ok: 0, changes: 1, error: 2 } as const;

/**
 * tex-fmt's warnings for one file, as `fmt` diagnostics. tex-fmt names the
 * line in the message, as `Line 3` or `line 3`.
 */
export function fmtDiagnostics(logs: string, path?: string): Diagnostic[] {
  return logs.split("\n").flatMap((log) => {
    const message = log.trim();
    if (!message) return [];
    const line = Number(/\bline (\d+)\b/i.exec(message)?.[1] ?? 1);
    return [
      {
        source: "fmt",
        code: "tex-fmt",
        severity: "warning",
        message,
        ...(path === undefined ? {} : { path }),
        line: Math.max(line, 1),
      } satisfies Diagnostic,
    ];
  });
}

const skippedDirectories = new Set(["node_modules"]);

/** Every file to format under the paths given, in a stable order. */
async function collect(
  io: CliIO,
  paths: readonly string[],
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
      } else if (entry.isFile() && FMT_EXTENSIONS.includes(extname(path))) {
        files.add(path);
      }
    }
  }
  for (const path of paths) {
    const absolute = resolve(io.cwd, path);
    try {
      // A file named on the command line is formatted whatever its extension.
      if ((await stat(absolute)).isDirectory()) await walk(absolute);
      else files.add(absolute);
    } catch (error) {
      errors.push(
        isMissing(error)
          ? `${path}: No such file or directory`
          : `${path}: ${message(error)}`,
      );
    }
  }
  return [...files];
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Runs `texfolia fmt` and returns its exit code. */
export async function fmt(
  io: CliIO,
  paths: readonly string[],
  options: FmtOptions = {},
): Promise<number> {
  const finder = new ConfigFinder(io.cwd);
  const explicit = options.config ? finder.load(options.config) : undefined;
  const configFor = (file: string) => explicit ?? finder.find(dirname(file));
  const show = (file: string) => relative(io.cwd, file) || file;
  const warn = (diagnostics: Diagnostic[]) => {
    if (options.quiet) return;
    for (const diagnostic of diagnostics)
      io.stderr(`${formatDiagnostic(diagnostic)}\n`);
  };

  // Every config must be valid before anything is formatted: running with
  // part of a config would format differently than the editor.
  const invalid = (configs: LoadedConfig[]) => {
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
  };

  if (options.stdin) {
    if (paths.length) {
      io.stderr("texfolia fmt: --stdin doesn't take paths.\n");
      return EXIT.error;
    }
    const loaded = await (explicit ?? finder.find(io.cwd));
    if (invalid([loaded])) return EXIT.error;
    const input = await io.stdin();
    try {
      const result = await formatLatex(
        input,
        texFmtOptionsFromConfig(loaded.config?.fmt ?? {}),
      );
      warn(fmtDiagnostics(result.logs));
      if (options.check)
        return result.output === input ? EXIT.ok : EXIT.changes;
      io.stdout(result.output);
      return EXIT.ok;
    } catch (error) {
      io.stderr(`<stdin>: ${message(error)}\n`);
      return EXIT.error;
    }
  }

  const errors: string[] = [];
  const files = await collect(io, paths.length ? paths : ["."], errors);
  for (const error of errors) io.stderr(`${error}\n`);
  const configs = await Promise.all(files.map(configFor));
  if (invalid(configs)) return EXIT.error;

  let changed = 0;
  let failed = errors.length;
  for (const [index, file] of files.entries()) {
    const shown = show(file);
    try {
      const input = await readFile(file, "utf8");
      const result = await formatLatex(
        input,
        texFmtOptionsFromConfig(configs[index]!.config?.fmt ?? {}),
      );
      warn(fmtDiagnostics(result.logs, shown));
      if (result.output === input) continue;
      changed++;
      if (options.check) io.stdout(`Would reformat: ${shown}\n`);
      else await writeFile(file, result.output);
    } catch (error) {
      failed++;
      io.stderr(`${shown}: ${message(error)}\n`);
    }
  }

  const unchanged = files.length - changed - (failed - errors.length);
  const count = (n: number) => `${n} file${n === 1 ? "" : "s"}`;
  const summary = [
    `${count(changed)} ${options.check ? "would be reformatted" : "reformatted"}`,
    `${count(unchanged)} ${options.check ? "already formatted" : "left unchanged"}`,
    ...(failed ? [`${count(failed)} failed`] : []),
  ];
  io.stdout(`${summary.join(", ")}\n`);
  if (failed) return EXIT.error;
  return options.check && changed ? EXIT.changes : EXIT.ok;
}
