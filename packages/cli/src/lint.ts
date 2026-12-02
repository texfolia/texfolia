import { readFile, writeFile } from "node:fs/promises";
import { dirname, relative } from "node:path";

import { type Diagnostic, formatDiagnostic } from "@texfolia/latex";
import { fix, lint as lintText, lintConfigDiagnostics } from "@texfolia/lint";

import { ConfigFinder, type LoadedConfig } from "./config.js";
import { collectFiles, errorMessage, reportInvalidConfigs } from "./files.js";
import type { CliIO } from "./io.js";

/** The files `texfolia lint` checks when it searches a directory. */
export const LINT_EXTENSIONS: readonly string[] = [".tex", ".ltx"];

export type LintCommandOptions = {
  /** Apply safe fixes and write the files. */
  fix?: boolean;
  /** Apply unsafe fixes too. Implies `fix`. */
  unsafeFixes?: boolean;
  /** Lint standard input. With `fix`, write the fixed text to standard output. */
  stdin?: boolean;
  /** A config file to use instead of the nearest `texfolia.toml`. */
  config?: string;
  /** `text`, one line per problem, or `json`, an array of diagnostics. */
  format?: "text" | "json";
  /** Exit with status 1 for warnings too, not just errors. */
  errorOnWarnings?: boolean;
};

/** Exit codes: no errors, problems found, or something failed. */
export const LINT_EXIT = { ok: 0, problems: 1, error: 2 } as const;

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** Runs `texfolia lint` and returns its exit code. */
export async function lint(
  io: CliIO,
  paths: readonly string[],
  options: LintCommandOptions = {},
): Promise<number> {
  const applyFixes = options.fix || options.unsafeFixes;
  const finder = new ConfigFinder(io.cwd);
  const explicit = options.config ? finder.load(options.config) : undefined;
  const configFor = (file: string) => explicit ?? finder.find(dirname(file));

  // Warns once per config about rule codes that don't exist.
  const warned = new Set<string>();
  const checkRules = (loaded: LoadedConfig) => {
    if (!loaded.config || loaded.path === undefined || warned.has(loaded.path))
      return;
    warned.add(loaded.path);
    const shown = relative(io.cwd, loaded.path) || loaded.path;
    for (const diagnostic of lintConfigDiagnostics(
      loaded.text,
      loaded.config,
      shown,
    ))
      io.stderr(`${formatDiagnostic(diagnostic)}\n`);
  };

  const run = (text: string, loaded: LoadedConfig, path?: string) => {
    const lintOptions = {
      rules: loaded.config?.lint?.rules,
      ...(path === undefined ? {} : { path }),
    };
    if (!applyFixes)
      return {
        output: text,
        fixed: 0,
        diagnostics: lintText(text, lintOptions),
      };
    return fix(text, { ...lintOptions, unsafe: options.unsafeFixes });
  };

  if (options.stdin) {
    if (paths.length) {
      io.stderr("texfolia lint: --stdin doesn't take paths.\n");
      return LINT_EXIT.error;
    }
    const loaded = await (explicit ?? finder.find(io.cwd));
    if (reportInvalidConfigs(io, [loaded])) return LINT_EXIT.error;
    checkRules(loaded);
    const result = run(await io.stdin(), loaded);
    // The fixed text goes to stdout, so the problems go to stderr.
    if (applyFixes) io.stdout(result.output);
    report(applyFixes ? io.stderr : io.stdout, options, {
      diagnostics: result.diagnostics,
      files: 1,
      fixed: result.fixed,
      fixedFiles: result.fixed ? 1 : 0,
      failed: 0,
    });
    return exitCode(result.diagnostics, options);
  }

  const errors: string[] = [];
  const files = await collectFiles(
    io,
    paths.length ? paths : ["."],
    LINT_EXTENSIONS,
    errors,
  );
  for (const error of errors) io.stderr(`${error}\n`);
  const configs = await Promise.all(files.map(configFor));
  if (reportInvalidConfigs(io, configs)) return LINT_EXIT.error;
  configs.forEach(checkRules);

  const diagnostics: Diagnostic[] = [];
  let fixed = 0;
  let fixedFiles = 0;
  let failed = errors.length;
  for (const [index, file] of files.entries()) {
    const shown = relative(io.cwd, file) || file;
    try {
      const input = await readFile(file, "utf8");
      const result = run(input, configs[index]!, shown);
      if (result.output !== input) {
        await writeFile(file, result.output);
        fixed += result.fixed;
        fixedFiles++;
      }
      diagnostics.push(...result.diagnostics);
    } catch (error) {
      failed++;
      io.stderr(`${shown}: ${errorMessage(error)}\n`);
    }
  }

  report(io.stdout, options, {
    diagnostics,
    files: files.length,
    fixed,
    fixedFiles,
    failed,
  });
  if (failed) return LINT_EXIT.error;
  return exitCode(diagnostics, options);
}

function exitCode(diagnostics: Diagnostic[], options: LintCommandOptions) {
  const failing = diagnostics.some(
    ({ severity }) =>
      severity === "error" ||
      (options.errorOnWarnings && severity === "warning"),
  );
  return failing ? LINT_EXIT.problems : LINT_EXIT.ok;
}

/** Writes the problems, and in text format a summary, to `out`. */
function report(
  out: (text: string) => void,
  options: LintCommandOptions,
  result: {
    diagnostics: Diagnostic[];
    files: number;
    fixed: number;
    fixedFiles: number;
    failed: number;
  },
) {
  const { diagnostics } = result;
  if (options.format === "json") {
    out(`${JSON.stringify(diagnostics, null, 2)}\n`);
    return;
  }
  for (const diagnostic of diagnostics)
    out(`${formatDiagnostic(diagnostic)}\n`);

  const lines: string[] = [];
  if (result.fixed)
    lines.push(
      `Fixed ${count(result.fixed, "problem")} in ${count(result.fixedFiles, "file")}.`,
    );
  const checked = count(result.files - result.failed, "file");
  if (!diagnostics.length) {
    lines.push(`No problems found in ${checked}.`);
  } else {
    const errors = diagnostics.filter(
      ({ severity }) => severity === "error",
    ).length;
    const warnings = diagnostics.filter(
      ({ severity }) => severity === "warning",
    ).length;
    const others = diagnostics.length - errors - warnings;
    const kinds = [
      ...(errors ? [count(errors, "error")] : []),
      ...(warnings ? [count(warnings, "warning")] : []),
      ...(others ? [count(others, "note")] : []),
    ];
    lines.push(
      `Found ${count(diagnostics.length, "problem")} (${kinds.join(", ")}) in ${checked}.`,
    );
    const safe = diagnostics.filter(({ fixes }) =>
      fixes?.some((fix) => fix.safe),
    ).length;
    const unsafe = diagnostics.filter(
      ({ fixes }) => fixes?.length && !fixes.some((fix) => fix.safe),
    ).length;
    const hints = [
      ...(safe ? [`${safe} fixable with --fix`] : []),
      ...(unsafe && !options.unsafeFixes
        ? [`${unsafe} ${safe ? "more " : ""}with --unsafe-fixes`]
        : []),
    ];
    if (hints.length) lines.push(`${hints.join(", ")}.`);
  }
  out(`${lines.join("\n")}\n`);
}
