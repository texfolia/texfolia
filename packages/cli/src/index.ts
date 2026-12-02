import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { EXIT, fmt } from "./fmt.js";
import { type CliIO, processIO } from "./io.js";
import { lint } from "./lint.js";

export {
  EXIT,
  FMT_EXTENSIONS,
  fmt,
  fmtDiagnostics,
  type FmtOptions,
} from "./fmt.js";
export { type CliIO, processIO } from "./io.js";
export {
  lint,
  type LintCommandOptions,
  LINT_EXIT,
  LINT_EXTENSIONS,
} from "./lint.js";

const usage = `Usage: texfolia <command> [options]

Commands:
  fmt [paths...]   Format LaTeX with tex-fmt, configured by texfolia.toml
  lint [paths...]  Find and fix problems in LaTeX, configured by texfolia.toml

Options:
  -h, --help       Show help
  -V, --version    Show the version
`;

const fmtUsage = `Usage: texfolia fmt [options] [paths...]

Formats .tex, .bib, .sty and .cls files with upstream tex-fmt. Directories
are searched, skipping hidden files and node_modules; files named directly
are formatted whatever their extension. With no paths, formats the current
directory.

Each file uses the [fmt] table of the nearest texfolia.toml in its directory
or a parent.

Options:
  --check          Don't write files; list the ones that would change
  --stdin          Format standard input and write it to standard output
  --config <path>  Use this config file instead of the nearest texfolia.toml
  -q, --quiet      Don't show tex-fmt's warnings
  -h, --help       Show help

Exit status: 0 when done, 1 when --check finds files to format, 2 on errors.
`;

const lintUsage = `Usage: texfolia lint [options] [paths...]

Checks .tex and .ltx files for mistakes, typography and outdated LaTeX.
Directories are searched, skipping hidden files and node_modules; files named
directly are checked whatever their extension. With no paths, checks the
current directory.

Each file uses the [lint] table of the nearest texfolia.toml in its directory
or a parent. Suppress a problem with a comment naming its rule:
  Wait... % texfolia-ignore ellipsis

Options:
  --fix              Apply safe fixes and write the files
  --unsafe-fixes     Apply unsafe fixes too, which may change what the
                     document means (implies --fix)
  --stdin            Check standard input; with --fix, write the fixed text
                     to standard output and the problems to standard error
  --config <path>    Use this config file instead of the nearest texfolia.toml
  --format <format>  text (default) or json, an array of diagnostics
  --error-on-warnings  Exit with status 1 for warnings too
  -h, --help         Show help

Exit status: 0 when there are no errors, 1 when there are, 2 when the command
fails.
`;

function version(): string {
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version: string };
  return manifest.version;
}

const fmtOptions = {
  check: { type: "boolean" },
  stdin: { type: "boolean" },
  config: { type: "string" },
  quiet: { type: "boolean", short: "q" },
  help: { type: "boolean", short: "h" },
} as const;

const lintOptions = {
  fix: { type: "boolean" },
  "unsafe-fixes": { type: "boolean" },
  stdin: { type: "boolean" },
  config: { type: "string" },
  format: { type: "string" },
  "error-on-warnings": { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

/** Runs the `texfolia` command with its arguments and returns the exit code. */
export async function run(
  args: readonly string[],
  io: CliIO = processIO(),
): Promise<number> {
  const [command, ...rest] = args;
  if (command === "-V" || command === "--version") {
    io.stdout(`${version()}\n`);
    return EXIT.ok;
  }
  if (command === undefined || command === "-h" || command === "--help") {
    (command ? io.stdout : io.stderr)(usage);
    return command ? EXIT.ok : EXIT.error;
  }
  if (command !== "fmt" && command !== "lint") {
    io.stderr(`texfolia: unknown command "${command}"\n\n${usage}`);
    return EXIT.error;
  }

  const commandUsage = command === "fmt" ? fmtUsage : lintUsage;
  const fail = (message: string) => {
    io.stderr(`texfolia ${command}: ${message}\n\n${commandUsage}`);
    return EXIT.error;
  };
  const help = () => {
    io.stdout(commandUsage);
    return EXIT.ok;
  };
  try {
    if (command === "fmt") {
      const { values, positionals } = parseArgs({
        args: [...rest],
        allowPositionals: true,
        options: fmtOptions,
      });
      return values.help ? help() : await fmt(io, positionals, values);
    }
    const { values, positionals } = parseArgs({
      args: [...rest],
      allowPositionals: true,
      options: lintOptions,
    });
    if (values.help) return help();
    const { format = "text" } = values;
    if (format !== "text" && format !== "json")
      return fail(`--format must be text or json, not "${format}"`);
    return await lint(io, positionals, {
      fix: values.fix,
      unsafeFixes: values["unsafe-fixes"],
      stdin: values.stdin,
      config: values.config,
      format,
      errorOnWarnings: values["error-on-warnings"],
    });
  } catch (error) {
    if ((error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS"))
      return fail((error as Error).message);
    throw error;
  }
}
