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
