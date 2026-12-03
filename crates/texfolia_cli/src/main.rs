use std::env;
use std::io;
use std::process;

use texfolia_cli::io::CliIO;

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let cwd = env::current_dir().unwrap_or_else(|_| ".".into());
    let mut stdout = io::stdout().lock();
    let mut stderr = io::stderr().lock();
    let mut stdin = io::stdin().lock();

    let mut cli_io = CliIO {
        cwd,
        stdout: &mut stdout,
        stderr: &mut stderr,
        stdin: &mut stdin,
    };

    let code = texfolia_cli::run(&args, &mut cli_io);
    process::exit(code);
}
