//! Compare Texfolia's formatter with tex-fmt v0.5.7 file by file.
//!
//! cargo run --release --bin compare -- [--out DIR] [key=value ...] FILE...
//!
//! `key=value` pairs are `[fmt]` settings (TOML values) for both formatters,
//! such as `wrap=false` or `format-tables=true`. For each file it prints
//! whether the outputs are identical, and checks that Texfolia's output is
//! idempotent and changes only whitespace (plus the `%` that starts a wrapped
//! comment line). With `--out`, both outputs are written for `diff -ru`.

use std::{env, fs, path::Path, process::ExitCode};

use fmt_bench::{config_from, tex_fmt, tex_fmt_args};
use texfolia_core::format::{FormatOptions, format, format_edits};

fn main() -> ExitCode {
    let mut out = None;
    let mut settings = Vec::new();
    let mut files = Vec::new();
    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--out" {
            out = args.next();
        } else if arg.contains('=') && !Path::new(&arg).exists() {
            settings.push(arg);
        } else {
            files.push(arg);
        }
    }
    let config = config_from(&settings);
    let tex_fmt_args = tex_fmt_args(&config);
    let options = FormatOptions::from_config(&config);
    let (mut same, mut failures, mut tex_fmt_unstable) = (0, 0, 0);
    for (index, file) in files.iter().enumerate() {
        let Ok(source) = fs::read_to_string(file) else {
            continue;
        };
        let baseline = tex_fmt(&source, &tex_fmt_args);
        let output = format(&source, &options);
        let identical = baseline == output;
        same += usize::from(identical);
        let idempotent = format(&output, &options) == output;
        let safe = whitespace_only(&source, &options);
        if !idempotent || !safe {
            failures += 1;
        }
        let stable = tex_fmt(&baseline, &tex_fmt_args) == baseline;
        tex_fmt_unstable += usize::from(!stable);
        if !identical || !idempotent || !safe {
            println!(
                "{file}\t{}\t{}\t{}\ttex-fmt-idempotent={stable}",
                if identical { "same" } else { "differs" },
                if idempotent { "idempotent" } else { "NOT-IDEMPOTENT" },
                if safe { "whitespace-only" } else { "CHANGES-TEXT" },
            );
        }
        if let Some(out) = &out {
            let name = format!("{index:03}-{}", Path::new(file).file_name().unwrap().to_string_lossy());
            for (dir, text) in [("tex-fmt", &baseline), ("texfolia", &output)] {
                let dir = Path::new(out).join(dir);
                fs::create_dir_all(&dir).unwrap();
                fs::write(dir.join(&name), text).unwrap();
            }
        }
    }
    println!(
        "{same} of {} identical to tex-fmt; {failures} not idempotent or not whitespace-only; tex-fmt not idempotent on {tex_fmt_unstable}",
        files.len()
    );
    if failures == 0 { ExitCode::SUCCESS } else { ExitCode::FAILURE }
}

/// Whether every edit replaces whitespace with whitespace, or, inside a
/// comment, with a line break, indentation and the `% ` of a wrapped comment.
fn whitespace_only(source: &str, options: &FormatOptions) -> bool {
    let formatted = format_edits(source, options);
    let blank = |s: &str| s.bytes().all(|b| matches!(b, b' ' | b'\t' | b'\n' | b'\r'));
    formatted.edits.iter().all(|edit| {
        let replaced = &source[edit.from..edit.to];
        let text = formatted.text(edit);
        if !blank(replaced) {
            return false;
        }
        match text.strip_suffix("% ") {
            None => blank(text),
            Some(text) => blank(text) && text.contains('\n') && in_comment(source, edit.from),
        }
    })
}

/// Whether `at` follows an unescaped `%` on its line.
fn in_comment(source: &str, at: usize) -> bool {
    let start = source[..at].rfind('\n').map_or(0, |i| i + 1);
    let mut escaped = false;
    for byte in source[start..at].bytes() {
        if byte == b'%' && !escaped {
            return true;
        }
        escaped = byte == b'\\' && !escaped;
    }
    false
}
