//! The formatter's correctness fixtures.
//!
//! - `format/upstream`: tex-fmt v0.5.7's own test files whose expected output
//!   the formatter matches byte for byte, with the settings tex-fmt's tests
//!   use (MIT, see `format/upstream/LICENSE`).
//! - `format/cases`: what the formatter does where it differs from tex-fmt
//!   on purpose, or where tex-fmt has no test. A case named `*.nowrap.tex`
//!   formats with `wrap = false`, `*.tables.tex` with `format-tables = true`.
//!   `TEXFOLIA_BLESS=1` rewrites the `.formatted.tex` files; review the diff.
//!
//! Every fixture must also format idempotently, change only whitespace (and
//! start wrapped comment lines with `% `), and give sorted, disjoint edits.

use std::{env, fs, path::Path};

use texfolia_core::format::{FormatOptions, format, format_edits};

fn options_for(name: &str) -> FormatOptions {
    let mut options = FormatOptions::default();
    match name.split('.').next().unwrap_or(name) {
        "lists" => options.lists.push("myitemize".into()),
        "no_indent_envs" => options
            .no_indent_envs
            .extend(["mydocument".into(), "myproof".into()]),
        "verbatim" => options.verbatims.push("myverbatim".into()),
        "tabsize" => options.tabsize = 4,
        "tables" | "overleaf_tables" => options.format_tables = true,
        "wrap_chars" | "wrap_chars_chinese" => {
            options.wrap_chars = vec![',', '，', '。', '：', '；', '？'];
        }
        "linear_map_chinese" => options.wrap_chars = vec!['，', '。', '：', '；', '？'],
        _ => {}
    }
    if name.ends_with(".nowrap") {
        options.wrap = false;
    }
    if name.ends_with(".tables") {
        options.format_tables = true;
    }
    if name.ends_with(".tabs") {
        options.tabs = true;
    }
    options
}

fn fixtures(dir: &str) -> Vec<(String, String)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/format")
        .join(dir);
    let mut files: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| {
            path.extension().is_some_and(|ext| ext == "tex")
                && !path.to_string_lossy().ends_with(".formatted.tex")
        })
        .collect();
    files.sort();
    files
        .into_iter()
        .map(|path| {
            let name = path.file_stem().unwrap().to_string_lossy().into_owned();
            (name, fs::read_to_string(&path).unwrap())
        })
        .collect()
}

fn all_fixtures() -> Vec<(String, String)> {
    let mut all = fixtures("upstream/source");
    all.extend(fixtures("cases"));
    assert!(all.len() > 30);
    all
}

#[test]
fn matches_tex_fmt_on_its_own_fixtures() {
    let target = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/format/upstream/target");
    for (name, source) in fixtures("upstream/source") {
        let expected = fs::read_to_string(target.join(format!("{name}.tex"))).unwrap();
        assert_eq!(format(&source, &options_for(&name)), expected, "{name}");
    }
}

#[test]
fn matches_the_reviewed_cases() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/format/cases");
    let bless = env::var_os("TEXFOLIA_BLESS").is_some();
    for (name, source) in fixtures("cases") {
        let output = format(&source, &options_for(&name));
        let path = dir.join(format!("{name}.formatted.tex"));
        if bless {
            fs::write(&path, &output).unwrap();
        }
        let expected = fs::read_to_string(&path).unwrap();
        assert_eq!(output, expected, "{name}");
    }
}

#[test]
fn is_idempotent() {
    for (name, source) in all_fixtures() {
        let options = options_for(&name);
        let once = format(&source, &options);
        assert_eq!(format(&once, &options), once, "{name}");
    }
}

#[test]
fn changes_only_whitespace() {
    let blank = |s: &str| s.bytes().all(|b| matches!(b, b' ' | b'\t' | b'\n' | b'\r'));
    for (name, source) in all_fixtures() {
        let formatted = format_edits(&source, &options_for(&name));
        for edit in &formatted.edits {
            let replaced = &source[edit.from..edit.to];
            let text = formatted.text(edit);
            assert!(blank(replaced), "{name}: replaces {replaced:?}");
            let text = text.strip_suffix("% ").unwrap_or(text);
            assert!(blank(text), "{name}: inserts {text:?}");
        }
    }
}

#[test]
fn edits_are_sorted_and_disjoint() {
    for (name, source) in all_fixtures() {
        let formatted = format_edits(&source, &options_for(&name));
        for pair in formatted.edits.windows(2) {
            assert!(pair[0].to <= pair[1].from, "{name}");
        }
        assert_eq!(
            formatted.apply(&source),
            format(&source, &options_for(&name)),
            "{name}"
        );
    }
}

#[test]
fn every_option_combination_is_idempotent_and_safe() {
    let blank = |s: &str| s.bytes().all(|b| matches!(b, b' ' | b'\t' | b'\n' | b'\r'));
    for (name, source) in all_fixtures() {
        for wrap in [false, true] {
            for format_tables in [false, true] {
                for (tabs, tabsize) in [(false, 2), (true, 1), (false, 0)] {
                    for wraplen in [80, 20] {
                        let options = FormatOptions {
                            wrap,
                            format_tables,
                            tabs,
                            tabsize,
                            wraplen,
                            ..options_for(&name)
                        };
                        let formatted = format_edits(&source, &options);
                        for edit in &formatted.edits {
                            assert!(blank(&source[edit.from..edit.to]), "{name} {options:?}");
                            let text = formatted.text(edit);
                            assert!(blank(text.strip_suffix("% ").unwrap_or(text)), "{name}");
                        }
                        let once = formatted.apply(&source);
                        assert_eq!(format(&once, &options), once, "{name} {options:?}");
                    }
                }
            }
        }
    }
}

#[test]
fn empty_and_blank_documents() {
    let options = FormatOptions::default();
    assert_eq!(format("", &options), "");
    assert_eq!(format(" \n\t\n", &options), "\n");
    assert_eq!(format("x", &options), "x\n");
    assert_eq!(format("x\r\n\r\n\r\n", &options), "x\r\n");
}

#[test]
fn reports_what_it_cannot_format() {
    let options = FormatOptions::default();
    let long = format!("{}\n", "x".repeat(100));
    let warnings = format_edits(&long, &options).warnings;
    assert_eq!(warnings.len(), 1);
    assert_eq!(warnings[0].line, 1);

    let unbalanced = "\\begin{a}\n{\n";
    let warnings = format_edits(unbalanced, &options).warnings;
    assert!(
        warnings
            .iter()
            .any(|w| w.message.contains("return to zero"))
    );

    let negative = "}\nx\n";
    let warnings = format_edits(negative, &options).warnings;
    assert!(
        warnings
            .iter()
            .any(|w| w.line == 1 && w.message.contains("below zero"))
    );

    let ignore = "% tex-fmt: on\n";
    let warnings = format_edits(ignore, &options).warnings;
    assert_eq!(warnings[0].line, 1);
}

#[test]
fn survives_random_input() {
    let mut seed = 0x9e37_79b9_7f4a_7c15u64;
    let mut next = |bound: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % bound.max(1) as u64) as usize
    };
    let pieces = [
        "{",
        "}",
        "(",
        ")",
        "[",
        "]",
        " ",
        "  ",
        "\t",
        "\n",
        "\r\n",
        "\\",
        "\\\\",
        "%",
        "$",
        "$$",
        "&",
        "\\(",
        "\\)",
        "\\[",
        "\\]",
        "\\begin{itemize}",
        "\\end{itemize}",
        "\\item ",
        "\\begin{tabular}{ll}",
        "\\end{tabular}",
        "\\begin{verbatim}",
        "\\end{verbatim}",
        "\\verb|x|",
        "\\verb+",
        "\\section{",
        "\\text{",
        "\\begin{equation}",
        "\\end{equation}",
        "% tex-fmt: off",
        "% tex-fmt: on",
        "% tex-fmt: skip",
        "word",
        "é",
        "日本",
        "😀",
        "\\ ",
    ];
    // TEXFOLIA_FUZZ_ROUNDS=100000 for a longer local run.
    let rounds = env::var("TEXFOLIA_FUZZ_ROUNDS")
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(400);
    for round in 0..rounds {
        let mut source = String::new();
        for _ in 0..next(200) {
            source.push_str(pieces[next(pieces.len())]);
        }
        let options = FormatOptions {
            wraplen: [80, 20, 5, 0][round % 4],
            format_tables: round % 3 == 0,
            ..FormatOptions::default()
        };
        let formatted = format_edits(&source, &options);
        for pair in formatted.edits.windows(2) {
            assert!(pair[0].to <= pair[1].from, "{source:?}");
        }
        let once = formatted.apply(&source);
        let twice = format(&once, &options);
        if twice != once
            && let Some(path) = env::var_os("TEXFOLIA_FUZZ_DUMP")
        {
            fs::write(&path, &source).unwrap();
            eprintln!(
                "wraplen={} format-tables={}",
                options.wraplen, options.format_tables
            );
        }
        assert_eq!(twice, once, "{source:?}");
    }
}
