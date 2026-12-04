pub mod cache;
pub mod config;
pub mod files;
pub mod fmt;
pub mod init;
pub mod io;
pub mod lint;

use crate::fmt::{EXIT_ERROR, EXIT_OK, FmtOptions, run_fmt};
use crate::init::{InitOptions, run_init};
use crate::io::CliIO;
use crate::lint::{LintCommandOptions, OutputFormat, run_lint};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

const USAGE: &str = "\
Usage: texfolia <command> [options]

Commands:
  init [folder]    Start a LaTeX project from a starter
  fmt [paths...]   Format LaTeX with tex-fmt, configured by texfolia.toml
  lint [paths...]  Find and fix problems in LaTeX, configured by texfolia.toml
  lsp [options]    Start the Language Server Protocol (LSP) server over stdio

Options:
  -h, --help       Show help
  -V, --version    Show the version
";

const INIT_USAGE: &str = "\
Usage: texfolia init [options] [folder]

Writes a starter's files (its main document, assets and texfolia.toml) into
the folder, creating it if needed; with no folder, into the current
directory. Also adds a .gitignore for LaTeX's build output and a VS Code
extension recommendation unless the folder already has them.

Nothing is written if any of the starter's files already exists there.

Without --template, asks which starter to use, or fails when standard input
isn't a terminal.

Options:
  -t, --template <id>  Use this starter; see --list for the ids
  --list               List the starters
  -h, --help           Show help

Exit status: 0 when done, 2 on errors.
";

const LSP_USAGE: &str = "\
Usage: texfolia lsp [options]

Starts the Texfolia language server over standard input and output. Exposes
formatting (.tex, .ltx, .bib, .sty, .cls), lint diagnostics (.tex, .ltx),
quick fixes, fix-all on save, and live texfolia.toml reloading.

Options:
  --stdio          Communicate over stdio (default)
  --config <path>  Use this config file instead of the nearest texfolia.toml
  -h, --help       Show help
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
        "init" => run_init_args(rest, io),
        "fmt" => run_fmt_args(rest, io),
        "lint" => run_lint_args(rest, io),
        "lsp" => match parse_lsp_args(rest, &io.cwd) {
            LspArgsOutcome::Help => {
                io.write_stdout(LSP_USAGE);
                EXIT_OK
            }
            LspArgsOutcome::Error(msg) => {
                io.write_stderr(&msg);
                EXIT_ERROR
            }
            LspArgsOutcome::Run(options) => {
                if let Err(err) = texfolia_lsp::run_stdio(options) {
                    io.write_stderr(&format!("texfolia lsp: {err}\n"));
                    EXIT_ERROR
                } else {
                    EXIT_OK
                }
            }
        },
        other => {
            io.write_stderr(&format!("texfolia: unknown command \"{other}\"\n\n{USAGE}"));
            EXIT_ERROR
        }
    }
}

fn run_init_args(args: &[String], io: &mut CliIO<'_>) -> i32 {
    let mut options = InitOptions::default();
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
        match arg.as_str() {
            "--" => after_double_dash = true,
            "-h" | "--help" => {
                io.write_stdout(INIT_USAGE);
                return EXIT_OK;
            }
            "--list" => options.list = true,
            "-t" | "--template" => {
                i += 1;
                if i >= args.len() {
                    io.write_stderr(&format!(
                        "texfolia init: Option '--template <id>' argument missing\n\n{INIT_USAGE}"
                    ));
                    return EXIT_ERROR;
                }
                options.template = Some(args[i].clone());
            }
            _ if arg.starts_with("--template=") => {
                options.template = Some(arg["--template=".len()..].to_string());
            }
            _ if arg.starts_with('-') && arg.len() > 1 => {
                io.write_stderr(&format!(
                    "texfolia init: Unknown option '{arg}'\n\n{INIT_USAGE}"
                ));
                return EXIT_ERROR;
            }
            _ => positionals.push(arg.clone()),
        }
        i += 1;
    }

    if positionals.len() > 1 {
        io.write_stderr(&format!(
            "texfolia init: expected one folder, got {}\n\n{INIT_USAGE}",
            positionals.len()
        ));
        return EXIT_ERROR;
    }
    run_init(io, positionals.first().map(String::as_str), &options)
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

pub enum LspArgsOutcome {
    Help,
    Error(String),
    Run(texfolia_lsp::LspOptions),
}

pub fn lsp_usage() -> &'static str {
    LSP_USAGE
}

pub fn parse_lsp_args(args: &[String], cwd: &std::path::Path) -> LspArgsOutcome {
    let mut config = None;
    let mut i = 0;

    while i < args.len() {
        let arg = &args[i];
        match arg.as_str() {
            "-h" | "--help" => return LspArgsOutcome::Help,
            "--stdio" => {}
            "--config" => {
                i += 1;
                if i >= args.len() {
                    return LspArgsOutcome::Error(format!(
                        "texfolia lsp: Option '--config <path>' argument missing\n\n{LSP_USAGE}"
                    ));
                }
                config = Some(crate::io::resolve_path(cwd, std::path::Path::new(&args[i])));
            }
            _ if arg.starts_with("--config=") => {
                let value = &arg["--config=".len()..];
                config = Some(crate::io::resolve_path(cwd, std::path::Path::new(value)));
            }
            _ => {
                return LspArgsOutcome::Error(format!(
                    "texfolia lsp: Unknown argument '{arg}'\n\n{LSP_USAGE}"
                ));
            }
        }
        i += 1;
    }

    LspArgsOutcome::Run(texfolia_lsp::LspOptions { config })
}
