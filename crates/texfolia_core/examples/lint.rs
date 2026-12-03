//! Lints .tex files and prints one line per diagnostic:
//! `path:line:column:code:message`. `--all` turns on the rules that are off by
//! default. `--time` prints only how long parsing and making the diagnostics
//! took, the best of 10 runs. Used to compare with ChkTeX and lacheck.
//!
//! cargo run --release -p texfolia_core --example lint -- [--time] [--all] FILE...

use std::{collections::BTreeMap, env, fs, time::Instant};

use texfolia_core::{Document, LintOptions, RULES, RuleLevel};

fn main() {
    let mut time = false;
    let mut all = false;
    let mut paths = Vec::new();
    for argument in env::args().skip(1) {
        match argument.as_str() {
            "--time" => time = true,
            "--all" => all = true,
            _ => paths.push(argument),
        }
    }
    let rules: BTreeMap<String, RuleLevel> = RULES
        .iter()
        .filter(|meta| all && meta.level == RuleLevel::Off)
        .map(|meta| (meta.code.to_string(), RuleLevel::Warning))
        .collect();
    let options = LintOptions {
        rules: Some(&rules),
        path: None,
    };
    let texts: Vec<String> = paths
        .iter()
        .map(|path| String::from_utf8_lossy(&fs::read(path).expect(path)).into_owned())
        .collect();
    if time {
        let (mut parse, mut report) = (f64::MAX, f64::MAX);
        let mut count = 0;
        for _ in 0..10 {
            let start = Instant::now();
            let documents: Vec<_> = texts
                .iter()
                .map(|text| Document::for_lint(text.as_bytes().to_vec()))
                .collect();
            let parsed = Instant::now();
            count = documents
                .iter()
                .map(|document| document.diagnostics(options).len())
                .sum::<usize>();
            parse = parse.min((parsed - start).as_secs_f64() * 1000.0);
            report = report.min(parsed.elapsed().as_secs_f64() * 1000.0);
        }
        println!("parse {parse:.2} ms, diagnostics {report:.2} ms, {count} diagnostics");
        return;
    }
    for (path, text) in paths.iter().zip(&texts) {
        let document = Document::for_lint(text.as_bytes().to_vec());
        for diagnostic in document.diagnostics(options) {
            println!(
                "{path}:{}:{}:{}:{}",
                diagnostic.location.line,
                diagnostic.location.column.unwrap_or(0),
                diagnostic.code,
                diagnostic.message
            );
        }
    }
}
