use std::env;
use std::io::{self, IsTerminal};
use std::process;

use texfolia_cli::io::CliIO;
use texfolia_cli::{LspArgsOutcome, lsp_usage, parse_lsp_args};

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let cwd = env::current_dir().unwrap_or_else(|_| ".".into());

    // Handle `lsp` before locking stdin/stdout because `lsp_server::Connection::stdio`
    // acquires those locks on its own I/O threads.
    if args.first().map(String::as_str) == Some("lsp") {
        let code = match parse_lsp_args(&args[1..], &cwd) {
            LspArgsOutcome::Help => {
                print!("{}", lsp_usage());
                0
            }
            LspArgsOutcome::Error(msg) => {
                eprint!("{msg}");
                2
            }
            LspArgsOutcome::Run(options) => {
                if let Err(err) = texfolia_lsp::run_stdio(options) {
                    eprintln!("texfolia lsp: {err}");
                    2
                } else {
                    0
                }
            }
        };
        process::exit(code);
    }

    let mut stdout = io::stdout().lock();
    let mut stderr = io::stderr().lock();
    let stdin_is_terminal = io::stdin().is_terminal();
    let mut stdin = io::stdin().lock();

    let mut cli_io = CliIO {
        cwd,
        stdout: &mut stdout,
        stderr: &mut stderr,
        stdin: &mut stdin,
        stdin_is_terminal,
    };

    let code = texfolia_cli::run(&args, &mut cli_io);
    process::exit(code);
}
