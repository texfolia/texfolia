//! Times formatting and linting one long line as it doubles in length. Each
//! doubling should roughly double the time; about 4x means something scans
//! the rest of the line again for each wrap or diagnostic.
//!
//! cargo run --release -p texfolia_core --example long_lines

use std::{hint::black_box, time::Instant};

use texfolia_core::{LintOptions, format::FormatOptions, format::format, lint};

/// The best of a few runs, in milliseconds.
fn best(mut run: impl FnMut()) -> f64 {
    (0..5)
        .map(|_| {
            let start = Instant::now();
            run();
            start.elapsed().as_secs_f64() * 1000.0
        })
        .fold(f64::MAX, f64::min)
}

/// `count` copies of `item` on one line.
fn line(item: impl Fn(usize) -> String, count: usize) -> String {
    let items: Vec<String> = (0..count).map(item).collect();
    items.join(" ") + "\n"
}

fn report(name: &str, sizes: &[usize], mut time: impl FnMut(usize) -> (usize, f64)) {
    println!("{name}");
    let mut previous: Option<f64> = None;
    for &size in sizes {
        let (bytes, ms) = time(size);
        let growth = previous.map_or(String::new(), |previous| {
            format!(", x{:.1} for x2 input", ms / previous)
        });
        println!("  {:>7} bytes: {ms:9.2} ms{growth}", bytes);
        previous = Some(ms);
    }
}

fn main() {
    let sizes = [2_000, 4_000, 8_000, 16_000];
    let options = FormatOptions::default();
    report("format: one wrapped paragraph line", &sizes, |count| {
        let text = line(|i| format!(r"word \emph{{x}} $a_{{{i}}}$"), count);
        (
            text.len(),
            best(|| drop(black_box(format(&text, &options)))),
        )
    });
    report("lint: one diagnostic per item, ASCII", &sizes, |count| {
        let text = line(|i| format!("see ... item{i}"), count);
        let options = LintOptions::default();
        (text.len(), best(|| drop(black_box(lint(&text, options)))))
    });
    report(
        "lint: one diagnostic per item, non-ASCII",
        &sizes,
        |count| {
            let text = line(|i| format!("café ... item{i}"), count);
            let options = LintOptions::default();
            (text.len(), best(|| drop(black_box(lint(&text, options)))))
        },
    );
}
