//! Warm, in-process formatting time: tex-fmt v0.5.7 against Texfolia.
//!
//! cargo run --release --bin bench -- [--iterations N] [--formatted]
//!   [key=value ...] FILE...
//!
//! For each file, every round types one character at a pseudo-random line
//! start (or deletes the one typed before), then times each formatter on the
//! edited text, alternating which runs first:
//!
//! - `tex-fmt`: `format_file` with prebuilt arguments, then a comparison with
//!   the input (what the language server did before NAT-598).
//! - `texfolia`: `format_edits`, the sorted edits the server and editor use.
//! - `texfolia-apply`: `format_edits` and building the output (the CLI).
//!
//! Files under 20 KB get more rounds, up to 20 times `--iterations`.
//!
//! `--formatted` formats each file with tex-fmt first, so the rounds see the
//! usual editor case: an already formatted document with one edit. Prints the
//! p50 and p95 per formatter in milliseconds.

use std::{env, fs, hint::black_box, time::Instant};

use fmt_bench::{config_from, percentile, tex_fmt, tex_fmt_args};
use texfolia_core::format::{FormatOptions, format_edits};

fn main() {
    let mut iterations = 300;
    let mut formatted = false;
    let mut settings = Vec::new();
    let mut files = Vec::new();
    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--iterations" => iterations = args.next().and_then(|n| n.parse().ok()).expect("a number"),
            "--formatted" => formatted = true,
            _ if arg.contains('=') && !std::path::Path::new(&arg).exists() => settings.push(arg),
            _ => files.push(arg),
        }
    }
    let config = config_from(&settings);
    let tex_fmt_args = tex_fmt_args(&config);
    let options = FormatOptions::from_config(&config);
    println!("file\tbytes\tformatter\tp50_ms\tp95_ms");
    for file in &files {
        let mut text = fs::read_to_string(file).expect(file);
        if formatted {
            text = tex_fmt(&text, &tex_fmt_args);
        }
        let line_starts: Vec<usize> = std::iter::once(0)
            .chain(text.match_indices('\n').map(|(i, _)| i + 1))
            .filter(|&i| i < text.len())
            .collect();
        let mut samples: [Vec<f64>; 3] = Default::default();
        let mut seed = 0x2545_f491_4f6c_dd1du64;
        let mut typed: Option<usize> = None;
        // Small files take microseconds, where one interruption moves the p95:
        // give them up to 20 times the rounds.
        let rounds = iterations.max((iterations * 20_000 / text.len().max(1)).min(iterations * 20));
        let warmup = 5;
        for round in 0..rounds + warmup {
            match typed.take() {
                Some(at) => {
                    text.remove(at);
                }
                None if !line_starts.is_empty() => {
                    seed ^= seed << 13;
                    seed ^= seed >> 7;
                    seed ^= seed << 17;
                    let at = line_starts[(seed % line_starts.len() as u64) as usize];
                    text.insert(at, 'x');
                    typed = Some(at);
                }
                None => {}
            }
            let mut time = |index: usize, f: &mut dyn FnMut()| {
                let start = Instant::now();
                f();
                if round >= warmup {
                    samples[index].push(start.elapsed().as_secs_f64() * 1e3);
                }
            };
            let mut runs: [(usize, &mut dyn FnMut()); 3] = [
                (0, &mut || {
                    let output = tex_fmt(&text, &tex_fmt_args);
                    black_box(output == text);
                }),
                (1, &mut || {
                    black_box(format_edits(&text, &options));
                }),
                (2, &mut || {
                    let output = format_edits(&text, &options).apply(&text);
                    black_box(output == text);
                }),
            ];
            if round % 2 == 1 {
                runs.reverse();
            }
            for (index, run) in runs.iter_mut() {
                time(*index, *run);
            }
        }
        for (name, values) in ["tex-fmt", "texfolia", "texfolia-apply"].iter().zip(&mut samples) {
            values.sort_by(f64::total_cmp);
            println!(
                "{file}\t{}\t{name}\t{:.4}\t{:.4}",
                text.len(),
                percentile(values, 0.5),
                percentile(values, 0.95)
            );
        }
    }
}
