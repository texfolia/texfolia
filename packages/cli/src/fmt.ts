import { readFile, writeFile } from "node:fs/promises";
import { dirname, relative } from "node:path";

import { type Diagnostic, formatDiagnostic } from "@texfolia/latex";
import { formatLatex, texFmtOptionsFromConfig } from "@texfolia/tex-fmt";

import { ConfigFinder } from "./config.js";
import { collectFiles, errorMessage, reportInvalidConfigs } from "./files.js";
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

  if (options.stdin) {
    if (paths.length) {
      io.stderr("texfolia fmt: --stdin doesn't take paths.\n");
      return EXIT.error;
    }
    const loaded = await (explicit ?? finder.find(io.cwd));
    if (reportInvalidConfigs(io, [loaded])) return EXIT.error;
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
      io.stderr(`<stdin>: ${errorMessage(error)}\n`);
      return EXIT.error;
    }
  }

  const errors: string[] = [];
  const files = await collectFiles(
    io,
    paths.length ? paths : ["."],
    FMT_EXTENSIONS,
    errors,
  );
  for (const error of errors) io.stderr(`${error}\n`);
  const configs = await Promise.all(files.map(configFor));
  if (reportInvalidConfigs(io, configs)) return EXIT.error;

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
      io.stderr(`${shown}: ${errorMessage(error)}\n`);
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
