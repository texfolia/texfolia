use texfolia_core::{Document, EventKind, LintOptions, Mode, RuleLevel, Span};

fn units(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

fn compare(document: &Document<u16>) {
    let rebuilt = Document::new(document.text().to_vec());
    let options = LintOptions::default();
    assert_eq!(
        document.syntax_diagnostics(options),
        rebuilt.syntax_diagnostics(options)
    );
    assert_eq!(document.diagnostics(options), rebuilt.diagnostics(options));
    assert!(document.events().eq(rebuilt.events()));
}

fn random(seed: &mut u32) -> usize {
    *seed ^= *seed << 13;
    *seed ^= *seed >> 17;
    *seed ^= *seed << 5;
    *seed as usize
}

#[test]
fn incremental_matches_a_full_scan_after_random_edits() {
    let paragraphs = [
        "Hello 😀… } \r\nFigure\n\\ref{a}, yes... and $sin(x)$",
        r"\begin{align}x_{max} &= max + \text{a $sin(b)$}\end{align}",
        "\\begin{verbatim}\n$sin(x)$ { % texfolia-ignore-file\n\\end{verbatim}",
        "% texfolia-ignore unmatched-brace, ellipsis: example\r\n {é}...",
        "% texfolia-ignore-start unmatched-environment\n\\begin{document}\n% texfolia-ignore-end",
        "$ unclosed\n\n\\begin{tikzpicture}{red}\n\\end{tikzpicture}",
        "\\def\\some#1{...} \\cite[maybe]{a...b} {\n[stuff]}",
    ];
    let replacements = [
        "",
        "$",
        "\\(",
        "\\]",
        "{",
        "\n",
        "\r\n",
        "\r",
        "😀",
        " \t",
        "}",
        "]",
        "%",
        r"\begin{a}",
        r"\end{a}",
        "é",
        "...",
        ")",
        r"\verb|",
    ];
    let original = units(&format!("{}\n\n", paragraphs.join("\n\n")).repeat(15));
    for mut seed in [1, 5, 42, 20261203] {
        let mut document = Document::new(original.clone());
        for edit in 0..600 {
            let from = random(&mut seed) % (document.text().len() + 1);
            let to = (from + random(&mut seed) % 8).min(document.text().len());
            let replacement = replacements[random(&mut seed) % replacements.len()];
            document
                .replace(Span::new(from, to), &units(replacement))
                .unwrap();
            let result = std::panic::catch_unwind(|| compare(&document));
            assert!(
                result.is_ok(),
                "seed state {seed}, edit {edit}, span {from}..{to}, replacement {replacement:?}"
            );
        }
    }
}

#[test]
fn paragraph_recovery_converges_after_unclosed_inline_math() {
    let text = "An ordinary paragraph with $sin(z)$ and a closing line.\n\n".repeat(4_000);
    for delimiter in ["$", r"\("] {
        let mut document = Document::new(units(&text));
        let from = 789 * 57 + 42;
        document
            .replace(Span::new(from, from), &units(delimiter))
            .unwrap();
        assert!(document.scanned_units() < 3_000);
        compare(&document);
    }

    let text = units("$ open\n\n...\n\\( open\r\n\r\nMore prose...\n");
    let document = Document::new(text);
    let diagnostics = document.diagnostics(LintOptions::default());
    assert_eq!(
        diagnostics.iter().map(|d| d.code).collect::<Vec<_>>(),
        ["unmatched-math", "ellipsis", "unmatched-math", "ellipsis"]
    );
}

#[test]
fn classifies_arguments_comments_and_modes_with_native_offsets() {
    let text = r"😀\ref[a]{b} \(\text{word $sin(x)$}\) % note";
    let parsed = Document::new(text.as_bytes().to_vec());
    let events: Vec<_> = parsed.events().collect();
    assert!(
        events
            .iter()
            .any(|e| e.kind == EventKind::Command && e.span.from == 4)
    );
    assert!(events.iter().any(|e| e.kind
        == EventKind::GroupStart {
            optional: true,
            argument: true
        }
        && e.mode == Mode::Code));
    assert!(events.iter().any(|e| e.kind
        == EventKind::GroupStart {
            optional: false,
            argument: true
        }
        && e.mode == Mode::TextInMath));
    assert_eq!(events.last().unwrap().kind, EventKind::Comment);
    let utf16 = Document::new(units(text));
    assert_eq!(
        parsed.diagnostics(LintOptions::default()),
        utf16.diagnostics(LintOptions::default())
    );
}

#[test]
fn patching_at_crlf_boundaries_preserves_columns_and_diagnostics() {
    let cases = ["😀\r\n}\r\n", "A\rB\n}\r", "A\n\r}\n"];
    for text in cases {
        for from in 0..=text.encode_utf16().count() {
            for replacement in ["", "\r", "\n", "\r\n", "}", "😀"] {
                let mut document = Document::new(units(text));
                let to = (from + 1).min(document.text().len());
                document
                    .replace(Span::new(from, to), &units(replacement))
                    .unwrap();
                compare(&document);
            }
        }
    }
}

#[test]
fn rejects_an_out_of_bounds_edit_without_mutating_the_document() {
    let mut document = Document::new(units("text..."));
    assert!(document.replace(Span::new(2, 100), &[]).is_err());
    assert_eq!(document.text(), units("text..."));
    compare(&document);
}

/// Every rule on, the ones that are off by default too.
fn all_rules() -> std::collections::BTreeMap<String, texfolia_core::RuleLevel> {
    texfolia_core::RULES
        .iter()
        .map(|meta| (meta.code.to_string(), texfolia_core::RuleLevel::Warning))
        .collect()
}

#[test]
fn incremental_lint_matches_a_full_scan_with_every_rule_on() {
    let paragraphs = [
        "\\newcommand{\\model}{LLaMA}\n\\makeatletter\\def\\x{\\@gobble}\\makeatother \\model\nwith e.g.\n  this and Fig.\n3, et al.\n\\cite{a}",
        "We call ``in-context \"learning\", and 'quoted' (as in \\textit{this) case} NASA.\nThen 640x480 -- a - b $x,$ \\[ y \\]\n. {\\em word} next \\TeX\\. Right",
        "\\begin{equation} a + \\ldots + b \\end{equation}. $1, ..., n$ \\left{ x \\right} $\\frac{a}$ \\alpha_1 word \\footnote{x}\n\\label{y}",
        "\\begin{verbatim}\na\tb\n\\end{verbatim} lost (unclosed\n\n\\usepackage{epsfig, % times\n underscore} file_name \\'i \\\"{i} $\\hat i$ don´t ```Hi''",
        "\\begin{tabular}{>{$}c<{$}} \\alpha & {\\bf x} \\end{tabular} \\ExplSyntaxOn a_b \\ExplSyntaxOff (word) word( $$ z $$",
        "\\begin{document} text \\end{document} after... e.g. this",
    ];
    let replacements = [
        "",
        "$",
        "{",
        "}",
        "\n",
        "\n\n",
        "\r\n",
        "\"",
        "``",
        "''",
        "(",
        ")",
        ".",
        " ",
        "~",
        "%",
        "\\newcommand{\\y}{Y}",
        "\\y ",
        "\\end{document}",
        "\\makeatletter",
        "\\begin{tikzcd}",
        "e.g. ",
        "NASA. ",
        "\\ExplSyntaxOn",
        "-",
        "x",
        "\\em ",
        "\\/",
    ];
    let rules = all_rules();
    let options = LintOptions {
        rules: Some(&rules),
        path: None,
    };
    let original = units(&format!("{}\n\n", paragraphs.join("\n\n")).repeat(8));
    for mut seed in [3, 7, 99, 20261204] {
        let mut document = Document::new(original.clone());
        document.incremental_diagnostics(options);
        for edit in 0..400 {
            let from = random(&mut seed) % (document.text().len() + 1);
            let to = (from + random(&mut seed) % 8).min(document.text().len());
            let replacement = replacements[random(&mut seed) % replacements.len()];
            document
                .replace(Span::new(from, to), &units(replacement))
                .unwrap();
            let rebuilt = Document::new(document.text().to_vec());
            assert_eq!(
                document.incremental_diagnostics(options),
                rebuilt.diagnostics(options),
                "seed state {seed}, edit {edit}, span {from}..{to}, replacement {replacement:?}"
            );
        }
    }
}

#[test]
fn cached_diagnostics_follow_edits_to_lines_fixes_and_suppressions() {
    let padding = "A line of ordinary prose.\r\n".repeat(90);
    let source = format!(
        "Before...\r\n{padding}% texfolia-ignore-start ellipsis\r\n\
         Hidden...\r\n{padding}% texfolia-ignore-end\r\n\
         😀 After... and $x^(a+\r\n{padding}b)$.\r\n"
    );
    let mut rules = all_rules();
    let options = LintOptions {
        rules: Some(&rules),
        path: Some("before.tex"),
    };
    let mut document = Document::for_lint(units(&source));
    assert_eq!(
        document.incremental_diagnostics(options),
        document.diagnostics(options)
    );
    for (old, new) in [
        ("Before", "New line\r\nBefore"),
        ("b)$", "b$"),
        (
            "texfolia-ignore-start ellipsis",
            "texfolia-ignore-start unmatched-brace",
        ),
        ("😀 After", "😀\nMore\nAfter"),
        ("texfolia-ignore-end\r\n", ""),
    ] {
        let old = units(old);
        let from = document
            .text()
            .windows(old.len())
            .position(|s| s == old)
            .unwrap();
        document
            .replace(Span::new(from, from + old.len()), &units(new))
            .unwrap();
        let rebuilt = Document::for_lint(document.text().to_vec());
        let options = LintOptions {
            path: Some("after.tex"),
            ..options
        };
        assert_eq!(
            document.incremental_diagnostics(options),
            rebuilt.diagnostics(options)
        );
    }

    rules.insert("ellipsis".into(), RuleLevel::Off);
    rules.insert("unused-suppression".into(), RuleLevel::Hint);
    let options = LintOptions {
        rules: Some(&rules),
        path: None,
    };
    assert_eq!(
        document.incremental_diagnostics(options),
        Document::for_lint(document.text().to_vec()).diagnostics(options)
    );
}

#[test]
fn cached_syntax_diagnostics_follow_edits_to_open_and_closed_environments() {
    let text = format!(
        "}}\n{}\\begin{{outer}}\n{}\\end{{different}}\n}}\n",
        "Some text\n".repeat(120),
        "More text\n".repeat(120),
    );
    let options = LintOptions::default();
    let mut document = Document::for_lint(text.into_bytes());
    assert_eq!(
        document.incremental_syntax_diagnostics(options),
        document.syntax_diagnostics(options)
    );
    let open = document
        .text()
        .windows(5)
        .position(|word| word == b"outer")
        .unwrap();
    document
        .replace(Span::new(open, open + 5), b"different")
        .unwrap();
    document.replace(Span::new(0, 0), b"\r\n\r\n").unwrap();
    let rebuilt = Document::for_lint(document.text().to_vec());
    assert_eq!(
        document.incremental_syntax_diagnostics(options),
        rebuilt.syntax_diagnostics(options)
    );
}
