import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { EXIT, fmt } from "./fmt.js";
import { type CliIO, processIO } from "./io.js";

export {
  EXIT,
  FMT_EXTENSIONS,
  fmt,
  fmtDiagnostics,
  type FmtOptions,
} from "./fmt.js";
export { type CliIO, processIO } from "./io.js";

const usage = `Usage: texfolia <command> [options]

Commands:
  fmt [paths...]   Format LaTeX with tex-fmt, configured by texfolia.toml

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

function version(): string {
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version: string };
  return manifest.version;
}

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
  if (command !== "fmt") {
    io.stderr(`texfolia: unknown command "${command}"\n\n${usage}`);
    return EXIT.error;
  }

  let parsed;
  try {
    parsed = parseArgs({
      args: [...rest],
      allowPositionals: true,
      options: {
        check: { type: "boolean" },
        stdin: { type: "boolean" },
        config: { type: "string" },
        quiet: { type: "boolean", short: "q" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    io.stderr(
      `texfolia fmt: ${error instanceof Error ? error.message : String(error)}\n\n${fmtUsage}`,
    );
    return EXIT.error;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    io.stdout(fmtUsage);
    return EXIT.ok;
  }
  return fmt(io, positionals, values);
}
