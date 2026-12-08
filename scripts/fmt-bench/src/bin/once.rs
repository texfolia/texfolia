//! Format files once each, N times, with Texfolia only (for profilers).
use std::{env, fs, hint::black_box};
use texfolia_core::format::{FormatOptions, format_edits};
fn main() {
    let mut args = env::args().skip(1);
    let rounds: usize = args.next().and_then(|n| n.parse().ok()).expect("rounds");
    let files: Vec<String> = args.map(|f| fs::read_to_string(f).unwrap()).collect();
    let options = FormatOptions::default();
    for _ in 0..rounds {
        for text in &files {
            black_box(format_edits(text, &options));
        }
    }
}
