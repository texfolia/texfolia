//! NAT-585: the prototype formatter's correctness fixtures.
//!
//! - `format/upstream`: tex-fmt v0.5.7's own test files whose expected output
//!   the prototype matches byte for byte (MIT, see `format/upstream/LICENSE`).
//! - `format/cases`: what the prototype does where it differs from tex-fmt
//!   or where tex-fmt has no test. `TEXFOLIA_BLESS=1` rewrites the
//!   `.formatted.tex` files; review the diff.
//!
//! Every fixture must also format idempotently, change only whitespace, give
//! the same result from UTF-16 units as from UTF-8, and give the same edits
//! after incremental edits as after a fresh parse.

use std::{env, fs, path::Path};

use texfolia_core::format::{FormatOptions, NoEvents, apply_edits, format};
use texfolia_core::{Document, Span};

fn options_for(name: &str) -> FormatOptions {
    let mut options = FormatOptions::default();
    match name {
        "lists" => options.lists.push("myitemize".into()),
        "no_indent_envs" => options
            .no_indent_envs
            .extend(["mydocument".into(), "myproof".into()]),
        "verbatim" => options.verbatims.push("myverbatim".into()),
        _ => {}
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
    assert!(all.len() > 15);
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
    let squash = |text: &str| -> String {
        text.chars()
            .filter(|c| !matches!(c, ' ' | '\t' | '\n' | '\r'))
            .collect()
    };
    for (name, source) in all_fixtures() {
        let output = format(&source, &options_for(&name));
        assert_eq!(squash(&output), squash(&source), "{name}");
    }
}

#[test]
fn utf16_matches_utf8() {
    for (name, source) in all_fixtures() {
        let options = options_for(&name);
        let units: Vec<u16> = source.encode_utf16().collect();
        let document = Document::new(units.clone());
        let mut output = Vec::new();
        let mut from = 0;
        for edit in document.format_edits(&options).unwrap() {
            output.extend_from_slice(&units[from..edit.span.from]);
            output.extend(edit.text.encode_utf16());
            from = edit.span.to;
        }
        output.extend_from_slice(&units[from..]);
        assert_eq!(
            String::from_utf16(&output).unwrap(),
            format(&source, &options),
            "{name}"
        );
    }
}

#[test]
fn incremental_edits_match_a_fresh_parse() {
    let mut seed = 0x9e37_79b9_7f4a_7c15u64;
    let mut next = |bound: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % bound.max(1) as u64) as usize
    };
    let insertions = ["{", "}", " ", "\n", "\\begin{itemize}", "\\item ", "%", "x"];
    for (name, source) in all_fixtures() {
        let options = options_for(&name);
        let mut text = source.into_bytes();
        let mut document = Document::new(text.clone());
        for _ in 0..40 {
            let from = next(text.len() + 1);
            let to = (from + next(4)).min(text.len());
            let insert = insertions[next(insertions.len())].as_bytes();
            // Keep the text valid UTF-8 by editing only at character boundaries.
            if !(is_boundary(&text, from) && is_boundary(&text, to)) {
                continue;
            }
            document.replace(Span::new(from, to), insert).unwrap();
            text.splice(from..to, insert.iter().copied());
            let fresh = Document::new(text.clone());
            assert_eq!(
                document.format_edits(&options).unwrap(),
                fresh.format_edits(&options).unwrap(),
                "{name}"
            );
        }
    }
}

fn is_boundary(text: &[u8], at: usize) -> bool {
    at == text.len() || text[at] & 0xc0 != 0x80
}

#[test]
fn needs_the_event_stream() {
    let document = Document::for_lint(b"\\begin{x}\n\\end{x}\n".to_vec());
    assert_eq!(
        document.format_edits(&FormatOptions::default()),
        Err(NoEvents)
    );
}

#[test]
fn edits_are_sorted_and_disjoint() {
    for (name, source) in all_fixtures() {
        let document = Document::new(source.as_bytes().to_vec());
        let edits = document.format_edits(&options_for(&name)).unwrap();
        for pair in edits.windows(2) {
            assert!(pair[0].span.to <= pair[1].span.from, "{name}");
        }
        assert_eq!(
            apply_edits(&source, &edits),
            format(&source, &options_for(&name))
        );
    }
}

#[test]
fn empty_and_blank_documents() {
    let options = FormatOptions::default();
    assert_eq!(format("", &options), "");
    assert_eq!(format(" \n\t\n", &options), "\n");
    assert_eq!(format("x", &options), "x\n");
}
