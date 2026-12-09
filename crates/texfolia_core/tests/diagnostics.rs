use texfolia_core::{Fix, LintOptions, TextEdit, apply_fixes, check_syntax, lint};

#[test]
fn applies_safe_fixes_and_leaves_conflicts_for_the_next_round() {
    let text = "😀 Wait... see figure \\ref{a}";
    let mut diagnostics = lint(text, LintOptions::default());
    let conflict = diagnostics[0].clone();
    diagnostics.insert(1, conflict);
    assert_eq!(
        apply_fixes(text, &diagnostics, false),
        ("😀 Wait\\dots{} see figure~\\ref{a}".into(), 2)
    );
}

#[test]
fn applies_unsafe_fixes_only_when_requested() {
    let text = "😀 }";
    let mut diagnostics = check_syntax(text, LintOptions::default());
    let location = diagnostics[0].location.clone();
    diagnostics[0].fixes.push(Fix {
        title: "Remove the closing brace".into(),
        safe: false,
        edits: vec![TextEdit {
            location,
            text: String::new(),
        }],
    });
    assert_eq!(apply_fixes(text, &diagnostics, false), (text.into(), 0));
    assert_eq!(apply_fixes(text, &diagnostics, true), ("😀 ".into(), 1));
}

#[test]
fn removes_both_ends_of_an_unused_suppression_range() {
    let text = "% texfolia-ignore-start ellipsis\r\nFine\r\n% texfolia-ignore-end";
    let diagnostics = lint(text, LintOptions::default());
    assert_eq!(diagnostics.len(), 1);
    assert_eq!(diagnostics[0].code, "unused-suppression");
    assert_eq!(apply_fixes(text, &diagnostics, false), ("Fine".into(), 1));
}

#[cfg(feature = "config")]
#[test]
fn resolves_formatter_defaults_without_overwriting_configured_values() {
    use texfolia_core::config::{FmtConfig, TabChar, parse_config};

    let parsed = parse_config(
        "[fmt]\nwraplen = 45\ntabchar = 'tab'\nwrap-chars = ['-']",
        None,
    );
    let fmt = parsed.config.unwrap().fmt.unwrap().with_defaults();
    assert_eq!(fmt.wrap, Some(true));
    assert_eq!(fmt.wraplen, Some(45));
    assert_eq!(fmt.wrapmin, Some(45));
    assert_eq!(fmt.tabsize, Some(2));
    assert_eq!(fmt.tabchar, Some(TabChar::Tab));
    assert_eq!(fmt.format_tables, Some(false));
    assert_eq!(fmt.wrap_chars, Some(vec!['-']));
    let default = FmtConfig::default().with_defaults();
    assert_eq!(default.wrapmin, Some(70));
    assert_eq!(default.wrap_chars, Some(vec![' ']));
}

#[cfg(feature = "config")]
#[test]
fn reads_compile_and_spelling_tables() {
    use texfolia_core::config::{Engine, is_relative_config_path, parse_config};

    let parsed = parse_config(
        "[compile]\nmain = 'chapters/thesis.tex'\nengine = 'lualatex'\n[spelling]\nlanguage = 'en-GB'\ngrammar = false\n",
        None,
    );
    let config = parsed.config.unwrap();
    let compile = config.compile.unwrap();
    assert_eq!(compile.main.as_deref(), Some("chapters/thesis.tex"));
    assert_eq!(compile.engine, Some(Engine::Lualatex));
    let spelling = config.spelling.unwrap();
    assert_eq!(spelling.language.as_deref(), Some("en-GB"));
    assert_eq!(spelling.grammar, Some(false));
    for path in ["/a.tex", "../a.tex", "a/./b.tex", "a//b.tex", "a\\b.tex"] {
        assert!(!is_relative_config_path(path), "{path}");
    }
    let invalid = parse_config("[compile]\nmain = 'notes.md'\n", None);
    assert!(invalid.config.is_none());
    assert_eq!(
        invalid.diagnostics[0].message,
        "compile.main: Use a .tex file, relative to texfolia.toml"
    );
}

#[test]
fn fix_repeats_until_nothing_applies_and_reports_what_is_left() {
    use texfolia_core::fix;

    let text = "Wait... see figure \\ref{a} }";
    let run = fix(text, LintOptions::default(), false);
    assert_eq!(run.output, "Wait\\dots{} see figure~\\ref{a} }");
    assert_eq!(run.fixed, 2);
    assert_eq!(run.diagnostics, lint(&run.output, LintOptions::default()));
    assert_eq!(fix("Fine", LintOptions::default(), false).fixed, 0);
}

#[test]
fn fix_edits_are_utf16_offsets_in_document_order() {
    use texfolia_core::{Document, Span};

    let text = "😀 Wait... see figure \\ref{a}";
    let doc = Document::for_lint(text.encode_utf16().collect::<Vec<_>>());
    let edits = doc.fix_edits(LintOptions::default(), false);
    let mut utf16: Vec<u16> = text.encode_utf16().collect();
    for (span, replacement) in edits.iter().rev() {
        utf16.splice(span.from..span.to, replacement.encode_utf16());
    }
    assert_eq!(
        String::from_utf16(&utf16).unwrap(),
        "😀 Wait\\dots{} see figure~\\ref{a}"
    );
    assert!(
        edits
            .windows(2)
            .all(|pair| pair[0].0.from <= pair[1].0.from)
    );
    assert_eq!(edits[0].0, Span::new(7, 10));
}
