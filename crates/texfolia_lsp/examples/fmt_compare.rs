//! NAT-585: compare the prototype formatter with tex-fmt on real files.
//!
//! For each file it formats with tex-fmt v0.5.7 (`wrap = false`,
//! `format-tables = false`, the prototype's scope) and with the prototype,
//! then reports whether the outputs match, whether each is idempotent, and
//! whether the prototype changed anything but whitespace. `--out DIR` writes
//! both outputs (`DIR/texfmt/…`, `DIR/proto/…`) for `diff -ru`.
//! `--apply texfmt` or `--apply proto` formats the files in place instead.
//!
//! cargo run --release -p texfolia_lsp --features format-prototype \
//!   --example fmt_compare -- [--out DIR | --apply texfmt|proto] FILE...

use std::{env, fs, path::Path};

use texfolia_core::config::FmtConfig;
use texfolia_core::format::{FormatOptions, format};
use texfolia_lsp::format::format_latex;

fn main() {
    let mut out = None;
    let mut apply = None;
    let mut paths = Vec::new();
    let mut args = env::args().skip(1);
    while let Some(argument) = args.next() {
        if argument == "--out" {
            out = args.next();
        } else if argument == "--apply" {
            apply = args.next();
        } else {
            paths.push(argument);
        }
    }
    let config = FmtConfig {
        wrap: Some(false),
        format_tables: Some(false),
        ..FmtConfig::default()
    };
    let options = FormatOptions::default();
    let (mut same, mut total) = (0, 0);
    for path in &paths {
        let Ok(text) = fs::read_to_string(path) else {
            eprintln!("skip (not UTF-8): {path}");
            continue;
        };
        total += 1;
        if let Some(which) = apply.as_deref() {
            let formatted = match which {
                "texfmt" => format_latex(&text, &config),
                "proto" => format(&text, &options),
                other => panic!("--apply takes texfmt or proto, not {other}"),
            };
            fs::write(path, formatted).unwrap();
            continue;
        }
        let upstream = format_latex(&text, &config);
        let ours = format(&text, &options);
        let upstream_stable = format_latex(&upstream, &config) == upstream;
        let ours_stable = format(&ours, &options) == ours;
        let whitespace_only = squash(&ours) == squash(&text);
        let differing = differing_lines(&upstream, &ours);
        if differing == 0 {
            same += 1;
        }
        println!(
            "{path}\tdiff-lines={differing}\ttexfmt-idempotent={upstream_stable}\tproto-idempotent={ours_stable}\tproto-whitespace-only={whitespace_only}"
        );
        if let Some(out) = &out {
            let name = path.trim_start_matches('/');
            for (dir, body) in [("texfmt", &upstream), ("proto", &ours)] {
                let target = Path::new(out).join(dir).join(name);
                fs::create_dir_all(target.parent().unwrap()).unwrap();
                fs::write(target, body).unwrap();
            }
        }
    }
    println!("identical: {same}/{total}");
}

/// The text without spaces, tabs or line breaks.
fn squash(text: &str) -> String {
    text.chars()
        .filter(|c| !matches!(c, ' ' | '\t' | '\n' | '\r'))
        .collect()
}

/// Lines that differ (removed plus added).
fn differing_lines(a: &str, b: &str) -> usize {
    similar::TextDiff::from_lines(a, b)
        .iter_all_changes()
        .filter(|change| change.tag() != similar::ChangeTag::Equal)
        .count()
}
