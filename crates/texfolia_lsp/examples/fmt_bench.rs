//! NAT-585: warm editor/LSP latency of the prototype formatter vs tex-fmt.
//!
//! For each file it opens the document as the language server does (UTF-16
//! units), then repeats: type one character at a pseudo-random line start
//! (or delete it again), and time each way of answering a formatting request
//! for the edited document:
//!
//! - `texfmt`: today's server: UTF-16 to a string, tex-fmt v0.5.7 with the
//!   prototype's scope (`wrap = false`, `format-tables = false`), compare.
//! - `texfmt-default`: the same with tex-fmt's defaults (wraps and aligns
//!   tables, so it does more than the prototype). For context only.
//! - `proto-warm`: the prototype on the document the server already parsed,
//!   returning LSP edits.
//! - `proto-reparse`: parse the whole document again, then the prototype.
//! - `proto-edits`: `proto-warm` without converting to LSP positions, and
//!   `events-walk`: only reading the parsed events, the floor for reuse.
//!
//! It also times the edit itself (`edit-events`: an incremental reparse that
//! keeps events, which the prototype needs; `edit-lint`: what the server
//! does today) and the CLI's in-process work on UTF-8 (`cli-texfmt`,
//! `cli-proto`: parse, format, apply). Prints p50 and p95 in milliseconds.
//!
//! cargo run --release -p texfolia_lsp --features format-prototype \
//!   --example fmt_bench -- [--iterations N] [--formatted] FILE...
//!
//! `--formatted` first formats each file with tex-fmt, so the benchmark sees
//! the usual editor case: a document that is already formatted.

use std::{env, fs, hint::black_box, time::Instant};

use texfolia_core::config::FmtConfig;
use texfolia_core::{Document, Span};
use texfolia_lsp::format::{format_latex, prototype_options, prototype_text_edits};

fn main() {
    let mut iterations = 200;
    let mut formatted = false;
    let mut paths = Vec::new();
    let mut args = env::args().skip(1);
    while let Some(argument) = args.next() {
        if argument == "--formatted" {
            formatted = true;
        } else if argument == "--iterations" {
            iterations = args.next().and_then(|n| n.parse().ok()).expect("a number");
        } else {
            paths.push(argument);
        }
    }
    let scoped = FmtConfig {
        wrap: Some(false),
        format_tables: Some(false),
        ..FmtConfig::default()
    };
    let defaults = FmtConfig::default();
    println!("file\tKB\tmeasure\tp50_ms\tp95_ms");
    for path in &paths {
        let mut text = fs::read_to_string(path).expect(path);
        if formatted {
            text = format_latex(&text, &scoped);
        }
        let units: Vec<u16> = text.encode_utf16().collect();
        let mut warm = Document::new(units.clone());
        let mut lint = Document::for_lint(units.clone());
        let mut samples: [(&str, Vec<f64>); 10] = [
            ("edit-lint", Vec::new()),
            ("edit-events", Vec::new()),
            ("texfmt", Vec::new()),
            ("texfmt-default", Vec::new()),
            ("proto-warm", Vec::new()),
            ("proto-reparse", Vec::new()),
            ("cli-texfmt", Vec::new()),
            ("cli-proto", Vec::new()),
            ("events-walk", Vec::new()),
            ("proto-edits", Vec::new()),
        ];
        let line_starts: Vec<usize> = std::iter::once(0)
            .chain(
                units
                    .iter()
                    .enumerate()
                    .filter(|(_, u)| **u == 10)
                    .map(|(i, _)| i + 1),
            )
            .filter(|&i| i < units.len())
            .collect();
        let mut seed = 0x2545_f491_4f6c_dd1du64;
        let mut inserted: Option<usize> = None;
        // Two warm-up rounds, then the measured ones.
        for round in 0..iterations + 2 {
            // Type a character at a line start, or delete the last one typed.
            let (span, replacement): (Span, &[u16]) = match inserted.take() {
                Some(at) => (Span::new(at, at + 1), &[]),
                None => {
                    seed ^= seed << 13;
                    seed ^= seed >> 7;
                    seed ^= seed << 17;
                    let at = line_starts[(seed % line_starts.len() as u64) as usize];
                    inserted = Some(at);
                    (Span::new(at, at), &[b'x' as u16])
                }
            };
            let measured = round >= 2;
            let mut time = |index: usize, f: &mut dyn FnMut()| {
                let start = Instant::now();
                f();
                if measured {
                    samples[index].1.push(start.elapsed().as_secs_f64() * 1e3);
                }
            };
            time(0, &mut || lint.replace(span, replacement).unwrap());
            time(1, &mut || warm.replace(span, replacement).unwrap());
            let current = warm.text().to_vec();
            time(2, &mut || {
                let text = String::from_utf16_lossy(&current);
                let formatted = format_latex(&text, &scoped);
                black_box(formatted == text);
            });
            time(3, &mut || {
                let text = String::from_utf16_lossy(&current);
                let formatted = format_latex(&text, &defaults);
                black_box(formatted == text);
            });
            time(4, &mut || {
                black_box(prototype_text_edits(&warm, &scoped));
            });
            time(5, &mut || {
                let document = Document::new(current.clone());
                black_box(prototype_text_edits(&document, &scoped));
            });
            let utf8 = String::from_utf16_lossy(&current);
            time(6, &mut || {
                black_box(format_latex(&utf8, &scoped));
            });
            let options = prototype_options(&scoped);
            time(7, &mut || {
                black_box(texfolia_core::format::format(&utf8, &options));
            });
            time(8, &mut || {
                black_box(warm.events().fold(0usize, |sum, event| sum ^ event.span.to));
            });
            time(9, &mut || {
                black_box(warm.format_edits(&options).unwrap());
            });
        }
        let kb = text.len() as f64 / 1024.0;
        for (name, values) in &mut samples {
            values.sort_by(f64::total_cmp);
            println!(
                "{path}\t{kb:.0}\t{name}\t{:.3}\t{:.3}",
                percentile(values, 0.5),
                percentile(values, 0.95)
            );
        }
    }
}

fn percentile(sorted: &[f64], p: f64) -> f64 {
    let index = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[index]
}
