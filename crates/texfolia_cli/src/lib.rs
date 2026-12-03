pub mod cache;
pub mod config;
pub mod files;
pub mod fmt;
pub mod io;
pub mod lint;

use crate::fmt::{EXIT_ERROR, EXIT_OK, FmtOptions, run_fmt};
use crate::io::CliIO;
use crate::lint::{LintCommandOptions, OutputFormat, run_lint};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

const USAGE: &str = "\
Usage: texfolia <command> [options]

Commands:
  fmt [paths...]   Format LaTeX with tex-fmt, configured by texfolia.toml
  lint [paths...]  Find and fix problems in LaTeX, configured by texfolia.toml

Options:
  -h, --help       Show help
  -V, --version    Show the version
";

const FMT_USAGE: &str = "\
Usage: texfolia fmt [options] [paths...]

Formats .tex, .bib, .sty and .cls files with upstream tex-fmt. Directories
are searched with .gitignore support, skipping hidden files and node_modules;
files named directly are formatted whatever their extension. With no paths,
formats the current directory.

Each file uses the [fmt] table of the nearest texfolia.toml in its directory
or a parent.

Options:
  --check          Don't write files; list the ones that would change
  --stdin          Format standard input and write it to standard output
  --config <path>  Use this config file instead of the nearest texfolia.toml
  --no-cache       Bypass the file cache
  -q, --quiet      Don't show tex-fmt's warnings
  -h, --help       Show help

Exit status: 0 when done, 1 when --check finds files to format, 2 on errors.
";

const LINT_USAGE: &str = "\
Usage: texfolia lint [options] [paths...]

Checks .tex and .ltx files for mistakes, typography and outdated LaTeX.
Directories are searched with .gitignore support, skipping hidden files and
node_modules; files named directly are checked whatever their extension. With
no paths, checks the current directory.

Each file uses the [lint] table of the nearest texfolia.toml in its directory
or a parent. Suppress a problem with a comment naming its rule:
  Wait... % texfolia-ignore ellipsis

Options:
  --fix                Apply safe fixes and write the files
  --unsafe-fixes       Apply unsafe fixes too, which may change what the
                       document means (implies --fix)
  --stdin              Check standard input; with --fix, write the fixed text
                       to standard output and the problems to standard error
  --config <path>      Use this config file instead of the nearest texfolia.toml
  --format <format>    text (default) or json, an array of diagnostics
  --error-on-warnings  Exit with status 1 for warnings too
  --no-cache           Bypass the file cache
  -h, --help           Show help

Exit status: 0 when there are no errors, 1 when there are, 2 when the command
fails.
";

/// Runs the `texfolia` command with its arguments and returns the exit code.
pub fn run(args: &[String], io: &mut CliIO<'_>) -> i32 {
    let Some((command, rest)) = args.split_first() else {
        io.write_stderr(USAGE);
        return EXIT_ERROR;
    };

    match command.as_str() {
        "-V" | "--version" => {
            io.write_stdout(&format!("{VERSION}\n"));
            EXIT_OK
        }
        "-h" | "--help" => {
            io.write_stdout(USAGE);
            EXIT_OK
        }
        "fmt" => run_fmt_args(rest, io),
        "lint" => run_lint_args(rest, io),
        other => {
            io.write_stderr(&format!("texfolia: unknown command \"{other}\"\n\n{USAGE}"));
            EXIT_ERROR
        }
    }
}

fn run_fmt_args(args: &[String], io: &mut CliIO<'_>) -> i32 {
    let mut options = FmtOptions::default();
    let mut positionals = Vec::new();
    let mut after_double_dash = false;
    let mut i = 0;

    while i < args.len() {
        let arg = &args[i];
        if after_double_dash {
            positionals.push(arg.clone());
            i += 1;
            continue;
        }
        if arg == "--" {
            after_double_dash = true;
            i += 1;
            continue;
        }
        match arg.as_str() {
            "-h" | "--help" => {
                io.write_stdout(FMT_USAGE);
                return EXIT_OK;
            }
            "--check" => options.check = true,
            "--stdin" => options.stdin = true,
            "-q" | "--quiet" => options.quiet = true,
            "--no-cache" => options.no_cache = true,
            "--config" => {
                i += 1;
                if i >= args.len() {
                    io.write_stderr(&format!(
                        "texfolia fmt: Option '--config <path>' argument missing\n\n{FMT_USAGE}"
                    ));
                    return EXIT_ERROR;
                }
                options.config = Some(args[i].clone());
            }
            _ if arg.starts_with("--config=") => {
                options.config = Some(arg["--config=".len()..].to_string());
            }
            _ if arg.starts_with('-') && arg.len() > 1 => {
                io.write_stderr(&format!(
                    "texfolia fmt: Unknown option '{arg}'\n\n{FMT_USAGE}"
                ));
                return EXIT_ERROR;
            }
            _ => positionals.push(arg.clone()),
        }
        i += 1;
    }

    run_fmt(io, &positionals, &options)
}

fn run_lint_args(args: &[String], io: &mut CliIO<'_>) -> i32 {
    let mut options = LintCommandOptions::default();
    let mut positionals = Vec::new();
    let mut after_double_dash = false;
    let mut i = 0;

    while i < args.len() {
        let arg = &args[i];
        if after_double_dash {
            positionals.push(arg.clone());
            i += 1;
            continue;
        }
        if arg == "--" {
            after_double_dash = true;
            i += 1;
            continue;
        }
        match arg.as_str() {
            "-h" | "--help" => {
                io.write_stdout(LINT_USAGE);
                return EXIT_OK;
            }
            "--fix" => options.fix = true,
            "--unsafe-fixes" => options.unsafe_fixes = true,
            "--stdin" => options.stdin = true,
            "--error-on-warnings" => options.error_on_warnings = true,
            "--no-cache" => options.no_cache = true,
            "--config" => {
                i += 1;
                if i >= args.len() {
                    io.write_stderr(&format!(
                        "texfolia lint: Option '--config <path>' argument missing\n\n{LINT_USAGE}"
                    ));
                    return EXIT_ERROR;
                }
                options.config = Some(args[i].clone());
            }
            _ if arg.starts_with("--config=") => {
                options.config = Some(arg["--config=".len()..].to_string());
            }
            "--format" => {
                i += 1;
                if i >= args.len() {
                    io.write_stderr(&format!(
                        "texfolia lint: Option '--format <format>' argument missing\n\n{LINT_USAGE}"
                    ));
                    return EXIT_ERROR;
                }
                match parse_format(&args[i]) {
                    Some(fmt) => options.format = fmt,
                    None => {
                        io.write_stderr(&format!(
                            "texfolia lint: --format must be text or json, not \"{}\"\n\n{LINT_USAGE}",
                            args[i]
                        ));
                        return EXIT_ERROR;
                    }
                }
            }
            _ if arg.starts_with("--format=") => {
                let val = &arg["--format=".len()..];
                match parse_format(val) {
                    Some(fmt) => options.format = fmt,
                    None => {
                        io.write_stderr(&format!(
                            "texfolia lint: --format must be text or json, not \"{val}\"\n\n{LINT_USAGE}"
                        ));
                        return EXIT_ERROR;
                    }
                }
            }
            _ if arg.starts_with('-') && arg.len() > 1 => {
                io.write_stderr(&format!(
                    "texfolia lint: Unknown option '{arg}'\n\n{LINT_USAGE}"
                ));
                return EXIT_ERROR;
            }
            _ => positionals.push(arg.clone()),
        }
        i += 1;
    }

    run_lint(io, &positionals, &options)
}

fn parse_format(value: &str) -> Option<OutputFormat> {
    match value {
        "text" => Some(OutputFormat::Text),
        "json" => Some(OutputFormat::Json),
        _ => None,
    }
}
