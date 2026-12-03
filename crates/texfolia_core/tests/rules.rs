//! Each rule's cases: what it finds, what it leaves alone, and what its fix
//! writes. The cases from @texfolia/lint's TypeScript tests come first.

use std::collections::BTreeMap;

use texfolia_core::{LintOptions, RULES, RuleLevel, apply_fixes, lint};

fn levels(rules: &[(&str, RuleLevel)]) -> BTreeMap<String, RuleLevel> {
    rules
        .iter()
        .map(|(code, level)| ((*code).to_string(), *level))
        .collect()
}

/// The codes reported for `text`, as `code@line:column`.
fn found_with(text: &str, rules: &BTreeMap<String, RuleLevel>) -> Vec<String> {
    let options = LintOptions {
        rules: Some(rules),
        path: None,
    };
    lint(text, options)
        .into_iter()
        .map(|diagnostic| {
            format!(
                "{}@{}:{}",
                diagnostic.code,
                diagnostic.location.line,
                diagnostic.location.column.unwrap_or(0)
            )
        })
        .collect()
}

fn found(text: &str) -> Vec<String> {
    found_with(text, &BTreeMap::new())
}

fn codes_with(text: &str, rules: &BTreeMap<String, RuleLevel>) -> Vec<&'static str> {
    let options = LintOptions {
        rules: Some(rules),
        path: None,
    };
    lint(text, options)
        .into_iter()
        .map(|diagnostic| diagnostic.code)
        .collect()
}

fn codes(text: &str) -> Vec<&'static str> {
    codes_with(text, &BTreeMap::new())
}

/// Only the given rule, at warning.
fn only(code: &str) -> BTreeMap<String, RuleLevel> {
    RULES
        .iter()
        .map(|meta| {
            let level = if meta.code == code {
                RuleLevel::Warning
            } else {
                RuleLevel::Off
            };
            (meta.code.to_string(), level)
        })
        .collect()
}

fn fix_with(text: &str, rules: &BTreeMap<String, RuleLevel>, unsafe_fixes: bool) -> String {
    let options = LintOptions {
        rules: Some(rules),
        path: None,
    };
    let mut output = text.to_string();
    for _ in 0..10 {
        let diagnostics = lint(&output, options);
        let (next, applied) = apply_fixes(&output, &diagnostics, unsafe_fixes);
        if applied == 0 || next == output {
            break;
        }
        output = next;
    }
    output
}

fn fixed(text: &str) -> String {
    fix_with(text, &BTreeMap::new(), false)
}

fn fixed_unsafe(text: &str) -> String {
    fix_with(text, &BTreeMap::new(), true)
}

/// The rule's findings in `text`, with only that rule on.
fn rule(code: &str, text: &str) -> Vec<String> {
    found_with(text, &only(code))
}

/// `text` after the rule's fixes, unsafe ones included, with only that rule on.
fn rule_fixed(code: &str, text: &str) -> String {
    fix_with(text, &only(code), true)
}

#[test]
fn every_rule_has_a_unique_kebab_case_code_and_a_description() {
    let mut seen = std::collections::BTreeSet::new();
    for meta in RULES {
        assert!(
            meta.code
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b == b'-' || b.is_ascii_digit()),
            "{}",
            meta.code
        );
        assert!(seen.insert(meta.code), "{} twice", meta.code);
        assert!(meta.description.len() > 20, "{}", meta.code);
    }
}

#[test]
fn pedantic_rules_are_off_and_the_rest_are_on() {
    for meta in RULES {
        let pedantic = meta.category == texfolia_core::Category::Pedantic;
        assert_eq!(pedantic, meta.level == RuleLevel::Off, "{}", meta.code);
    }
}

// Cases from @texfolia/lint.

#[test]
fn skipped_regions_are_not_prose() {
    let text = [
        "% Wait... e.g. this",
        r"\verb|Wait...| \url{https://a.b/c...d} \label{a...b}",
        r"\begin{verbatim}",
        r#"Wait... "quoted""#,
        r"\end{verbatim}",
        r"\begin{tikzpicture} \node {Wait...}; \end{tikzpicture}",
        r"\begin{tabular}{|c|} a \end{tabular}",
    ]
    .join("\n");
    assert_eq!(codes(&text), Vec::<&str>::new());
}

#[test]
fn command_space() {
    assert_eq!(found(r"\LaTeX is fun"), ["command-space@1:1"]);
    assert_eq!(
        fixed("\\LaTeX is and \\today\nwe"),
        "\\LaTeX{} is and \\today{}\nwe"
    );
    assert!(codes(r"\LaTeX{} is \LaTeX\ is \TeX. \LaTeX, $\dots x$").is_empty());
}

#[test]
fn nonbreaking_space() {
    assert_eq!(
        found(r"see figure \ref{a} and \cite{b}"),
        ["nonbreaking-space@1:11", "nonbreaking-space@1:23"]
    );
    assert_eq!(fixed("Figure\n\\ref{a}"), r"Figure~\ref{a}");
    assert!(
        codes("Figure~\\ref{a}. \\ref{b} \\foo \\ref{c}\n\n\\cite{d} see \\cref{e}").is_empty()
    );
}

#[test]
fn footnote_space() {
    assert_eq!(found(r"word \footnote{x}"), ["footnote-space@1:5"]);
    assert_eq!(fixed(r"word \footnote{x}"), r"word\footnote{x}");
    assert_eq!(fixed("word.\n  \\footnote{x}"), "word.%\n  \\footnote{x}");
}

#[test]
fn ellipsis() {
    assert_eq!(fixed("Wait... and so..."), r"Wait\dots{} and so\dots");
    assert_eq!(fixed("a...b, c...,"), r"a\dots{}b, c\dots,");
    assert_eq!(codes("Wait.... $1,...,n$"), ["math-dots"]);
}

#[test]
fn abbreviation_spacing() {
    assert_eq!(
        fixed("e.g. this, i.e. that, cf. Smith"),
        r"e.g.\ this, i.e.\ that, cf.\ Smith"
    );
    assert_eq!(fixed("e.g.\n  this"), "e.g.\\\n  this");
    assert!(codes("and etc. Then. Smith et al. Then. e.g., this e.g.~this").is_empty());
    assert_eq!(codes("and etc. and more"), ["abbreviation-spacing"]);
    assert!(codes(r"\frenchspacing e.g. this").is_empty());
    // Titles stay with the name.
    assert_eq!(
        fixed("Ask Dr. Smith and Prof. Jones"),
        "Ask Dr.~Smith and Prof.~Jones"
    );
}

#[test]
fn space_before_punctuation() {
    assert_eq!(fixed("word , and word ."), "word, and word.");
    assert_eq!(codes("Quoi ? Oui ! a : b ; c .5 and so ..."), ["ellipsis"]);
    // A file extension isn't a period.
    assert!(codes("the .tex files").is_empty());
}

#[test]
fn space_around_tie() {
    assert_eq!(
        fixed(r"Figure ~\ref{a} and A~ B"),
        r"Figure~\ref{a} and A~B"
    );
    assert_eq!(rule("space-around-tie", "a ~ b"), ["space-around-tie@1:2"]);
    assert_eq!(rule_fixed("space-around-tie", "a ~ b"), "a~b");
}

#[test]
fn straight_double_quotes() {
    let text = r#"He said "hello there"."#;
    assert_eq!(codes(text), ["straight-double-quotes"]);
    assert_eq!(fixed(text), text);
    assert_eq!(fixed_unsafe(text), "He said ``hello there''.");
    assert!(codes(r#"Stra"se and "a"#).is_empty());
}

#[test]
fn opening_quote() {
    assert_eq!(
        fixed_unsafe("a 'single' and ''double''"),
        "a `single' and ``double''"
    );
    assert!(codes("don't, the '90s, rock 'n roll").is_empty());
}

#[test]
fn number_range_dash() {
    let rules = levels(&[("number-range-dash", RuleLevel::Warning)]);
    assert!(codes("pages 10-20").is_empty());
    assert_eq!(
        codes_with("pages 10-20 on 2026-12-02 or x-1", &rules),
        ["number-range-dash"]
    );
    assert_eq!(fix_with("pages 10-20", &rules, true), "pages 10--20");
}

#[test]
fn math_operator() {
    assert_eq!(
        fixed(r"$sin x + log(y) + \frac{max}{2}$"),
        r"$\sin x + \log(y) + \frac{\max}{2}$"
    );
    assert_eq!(
        fixed(r"\begin{align} lim_{n} \end{align}"),
        r"\begin{align} \lim_{n} \end{align}"
    );
    assert!(codes(
        r"$asin + x_{max} + x_max + \mathrm{sin} + \text{min} + \operatorname{sin}$ \textsc{sin}"
    )
    .is_empty());
    assert!(codes(r"$a = \textsc{arg} b$").is_empty());
}

#[test]
fn script_braces() {
    assert_eq!(fixed("$10^10 + x_12$"), "$10^{10} + x_{12}$");
    assert!(
        codes(
            r"$x^2 + x_{ij} + x_ij + W_qV + e^x$ \begin{equation} a \label{eq_ab} \end{equation}"
        )
        .is_empty()
    );
    // x^(a+b) raises only the parenthesis.
    assert_eq!(found("$e^(a+b) c$"), ["script-braces@1:3"]);
    assert_eq!(fixed("$e^(a+(b)) c$"), "$e^{(a+(b))} c$");
}

#[test]
fn display_math_dollars() {
    assert_eq!(fixed("$$ a = b $$"), r"\[ a = b \]");
    assert!(codes(r"\[ a \] $a$").is_empty());
}

#[test]
fn font_declaration_argument() {
    assert_eq!(
        found(r"\em{word} \bfseries{x}"),
        [
            "font-declaration-argument@1:1",
            "font-declaration-argument@1:11"
        ]
    );
    assert_eq!(fixed_unsafe(r"\em{word}"), r"\emph{word}");
    assert_eq!(fixed(r"\em{word}"), r"\em{word}");
}

#[test]
fn deprecated_font_command() {
    assert_eq!(
        fixed(r"A {\bf bold} and {\it x} word"),
        r"A \textbf{bold} and \textit{x} word"
    );
    assert_eq!(
        fixed(r"\caption{\bf Results.} and {\tt {\small code}}"),
        r"\caption{\textbf{Results.}} and \texttt{{\small code}}"
    );
    assert_eq!(
        fixed(r"$\log({\rm softmax}) + i^{\rm th}$"),
        r"$\log(\mathrm{softmax}) + i^{\mathrm{th}}$"
    );
    // Another switch in the group, or a font change around it.
    assert_eq!(
        fixed(r"{\bf\it x} {\it a {\bf b}} \emph{{\bf c}}"),
        r"{\bf\it x} \textit{a {\bf b}} \emph{{\bf c}}"
    );
    assert_eq!(
        fixed_unsafe(r"{\bf\it x} {\it a {\bf b}}"),
        r"\textbf{\itshape x} \textit{a \textbf{b}}"
    );
    // A switch that doesn't open its group, or a group with a paragraph break.
    assert_eq!(
        fixed_unsafe("{a \\bf b} {\\bf a\n\nb}"),
        "{a \\bfseries b} {\\bfseries a\n\nb}"
    );
    let math = lint(r"$x \sc y$", LintOptions::default());
    assert!(math[0].fixes.is_empty());
    assert!(
        rule(
            "deprecated-font-command",
            r"\bfseries x \textbf{y} {\em z} \mathbf{a}"
        )
        .is_empty()
    );
    let styled = lint(r"\textbf{\it x}", LintOptions::default());
    assert!(!styled[0].fixes[0].safe);
}

#[test]
fn eqnarray_and_obsolete_package() {
    let diagnostics = lint(
        "\\usepackage[final]{epsfig, amsmath,subfigure}\n\\begin{eqnarray*} a \\end{eqnarray*}",
        LintOptions::default(),
    );
    let summary: Vec<_> = diagnostics
        .iter()
        .map(|d| {
            (
                d.code,
                d.location.column.unwrap(),
                d.message.as_str(),
                d.fixes.len(),
            )
        })
        .collect();
    assert_eq!(
        summary,
        [
            (
                "obsolete-package",
                20,
                "The epsfig package is obsolete; use graphicx",
                0
            ),
            (
                "obsolete-package",
                36,
                "The subfigure package is obsolete; use subcaption",
                0
            ),
            (
                "eqnarray",
                8,
                "eqnarray* spaces equations badly; use align* from amsmath",
                0
            ),
        ]
    );
    // A commented-out package isn't used.
    assert!(codes("\\usepackage{amsmath, % times\n graphicx}").is_empty());
}

#[test]
fn suppressions() {
    let text = [
        "Wait... % texfolia-ignore ellipsis",
        "% texfolia-ignore ellipsis: a quotation",
        "Wait...",
        "Wait...",
        "% texfolia-ignore-start ellipsis",
        "Wait...",
        "% texfolia-ignore-end",
        "Wait...",
    ]
    .join("\n");
    assert_eq!(codes(&text), ["ellipsis", "ellipsis"]);
    assert!(codes("% texfolia-ignore-file\nWait... e.g. this").is_empty());
}

#[test]
fn fix_applies_safe_fixes_in_rounds() {
    assert_eq!(
        fixed(r#"\LaTeX is... "fun" e.g. this \ref{a}"#),
        r#"\LaTeX{} is\dots{} "fun" e.g.\ this~\ref{a}"#
    );
}

#[test]
fn definitions_are_not_prose() {
    assert_eq!(codes(r"\def\x#1{\tt Wait... #1} Wait..."), ["ellipsis"]);
    assert!(codes(r"\newcommand*{\x}{\textcolor{red}} \renewcommand*{\sc}{x}").is_empty());
}

// The rules ported from ChkTeX and lacheck.

#[test]
fn unmatched_parenthesis() {
    assert_eq!(
        rule("unmatched-parenthesis", "a (b c.\n\nword) e"),
        ["unmatched-parenthesis@1:3", "unmatched-parenthesis@3:5"]
    );
    // Parentheses may close in a styled group, and list markers and smileys
    // have no partner.
    assert!(
        rule(
            "unmatched-parenthesis",
            r"(e.g., \textit{a b}) (x \emph{y)} 1) first, a) second :) ;-) \item b)"
        )
        .is_empty()
    );
    // A footnote is a paragraph of its own.
    assert_eq!(
        rule("unmatched-parenthesis", r"a (\footnote{note) c} d)"),
        ["unmatched-parenthesis@1:18"]
    );
    assert!(
        rule(
            "unmatched-parenthesis",
            "$f(x$ and $)$ \\verb|(| \\url{a(b}"
        )
        .is_empty()
    );
}

#[test]
fn missing_argument() {
    assert_eq!(
        rule("missing-argument", r"$\frac{a}$"),
        ["missing-argument@1:2"]
    );
    assert_eq!(
        rule("missing-argument", r"$\hat$"),
        ["missing-argument@1:2"]
    );
    assert_eq!(
        rule("missing-argument", "\\section\n\nText"),
        ["missing-argument@1:1"]
    );
    assert_eq!(
        rule("missing-argument", r"{\textbf}"),
        ["missing-argument@1:2"]
    );
    assert!(rule(
        "missing-argument",
        r"$\frac12 + \frac a b + \hat\Sigma + \sqrt[3]{x} + \frac{\hat x}{y}$ \section*[s]{t} \'e \^{}"
    )
    .is_empty());
    // An unknown command's argument may hold anything.
    assert!(rule("missing-argument", r"\setlist{font={\textnormal}}").is_empty());
}

#[test]
fn math_mode_command() {
    assert_eq!(
        found(r"Let \alpha be \frac{1}{2} and a_1 $\item$"),
        [
            "math-mode-command@1:5",
            "math-mode-command@1:15",
            "math-mode-command@1:32",
            "math-mode-command@1:36",
        ]
    );
    assert_eq!(fixed(r"It is 5 \times 4."), r"It is 5 $\times$ 4.");
    assert!(
        codes(
            r"$\alpha$ \(\frac12\) \ensuremath{\alpha} \text{a} \url{a_b} \label{a_b} \foo{\alpha}"
        )
        .is_empty()
    );
    assert!(codes("\\begin{tabular}{>{$}c<{$}} \\alpha \\end{tabular}").is_empty());
    assert!(codes(r"\begin{tikzcd} A \arrow[r, \alpha] \end{tikzcd}").is_empty());
    assert!(codes("\\usepackage{underscore} file_name").is_empty());
}

#[test]
fn unescaped_delimiter() {
    assert_eq!(
        found(r"$\left{ x \right}$"),
        ["unescaped-delimiter@1:2", "unescaped-delimiter@1:11"]
    );
    assert_eq!(fixed(r"$\left{ x \right}$"), r"$\left\{ x \right\}$");
    assert!(codes(r"$\left\{ x \right. \bigl( y \bigr)$").is_empty());
}

#[test]
fn at_in_command() {
    assert_eq!(
        found(r"\foo@bar and \@ifnextchar"),
        ["at-in-command@1:1", "at-in-command@1:14"]
    );
    assert!(codes(
        "\\makeatletter\n\\def\\x{\\@gobble}\n\\makeatother\nEnd\\@. \\begin{tikzpicture}\\pgf@x\\end{tikzpicture}"
    )
    .is_empty());
}

#[test]
fn unintended_command() {
    assert_eq!(found(r"\TeX\. Right?"), ["unintended-command@1:5"]);
    assert_eq!(fixed(r"\TeX\. Right?"), r"\TeX. Right?");
    assert_eq!(rule_fixed("unintended-command", r#"a \" b"#), r#"a \"{} b"#);
    assert!(codes(r#"\'e \"{o} \~{} \. "#).len() == 1);
}

#[test]
fn ignored_text() {
    assert_eq!(
        found("\\begin{verbatim}\nx\n\\end{verbatim} lost\n"),
        ["ignored-text@3:16"]
    );
    assert_eq!(
        fixed("\\begin{verbatim}\nx\n\\end{verbatim} lost\n"),
        "\\begin{verbatim}\nx\n\\end{verbatim}\nlost\n"
    );
    assert_eq!(
        found("\\begin{document}x\\end{document} notes\nmore notes... e.g. this"),
        ["ignored-text@1:33"]
    );
    assert!(
        codes("\\begin{verbatim}\nx\n\\end{verbatim} % fine\n\\begin{document}\\end{document}\n")
            .is_empty()
    );
}

#[test]
fn mixed_quotes() {
    assert_eq!(found("There are `'examples'' here."), ["mixed-quotes@1:11"]);
    assert!(codes("``a'' `b' ``\\,`c'\\,''").is_empty());
}

#[test]
fn verbatim_tab() {
    assert_eq!(
        found("\\begin{verbatim}\na\tb\n\\end{verbatim}"),
        ["verbatim-tab@2:2"]
    );
    assert_eq!(
        fixed_unsafe("\\begin{verbatim}\na\tb\n\\end{verbatim}"),
        "\\begin{verbatim}\na       b\n\\end{verbatim}"
    );
    assert!(codes("\\begin{lstlisting}\na\tb\n\\end{lstlisting}").is_empty());
}

#[test]
fn math_double_dash() {
    assert_eq!(found("$1--2$"), ["math-double-dash@1:3"]);
    assert!(codes("$1-2$ 1--2 $x---y$").is_empty());
}

#[test]
fn label_space() {
    assert_eq!(
        found(r"see this \label{a} and that \index{b}"),
        ["label-space@1:9", "label-space@1:28"]
    );
    assert_eq!(fixed(r"this \label{a}"), r"this\label{a}");
    assert!(codes("\\section{A} \\label{a}\nText.\n\\label{b} \\caption{x}\\label{c}").is_empty());
}

#[test]
fn math_dots() {
    assert_eq!(
        fixed(r"$a + \ldots + b$ $1, \cdots, n$"),
        r"$a + \cdots + b$ $1, \ldots, n$"
    );
    assert_eq!(
        fixed("$1, ..., n$ $a + ... + b$ $x ...$"),
        r"$1, \ldots, n$ $a + \cdots + b$ $x \dots$"
    );
    assert!(codes(r"$a \ldots b$ $1 + \dots + n$ $\cdots$").is_empty());
}

#[test]
fn sentence_spacing() {
    assert_eq!(
        found("I saw a UFO. Then it left."),
        ["sentence-spacing@1:12"]
    );
    assert_eq!(fixed("Ask NASA! Then go."), r"Ask NASA\@! Then go.");
    assert!(
        codes("J. R. R. Tolkien. The PhD. student. UFO\\@. Then. \\frenchspacing NASA. Then")
            .is_empty()
    );
}

#[test]
fn spaced_hyphen() {
    assert_eq!(fixed("pizza - that is"), "pizza -- that is");
    assert!(codes("a well-known x - y -- z --- w \\item - list C[j - 1]").is_empty());
}

#[test]
fn closing_quote() {
    assert_eq!(
        fixed("a `word` here, ``this`` too"),
        "a `word' here, ``this'' too"
    );
    assert!(codes("``word'' `x' a``b").is_empty());
}

#[test]
fn three_quotes() {
    assert_eq!(fixed("```Hello', he said''"), r"``\,`Hello', he said''");
    assert_eq!(rule("three-quotes", "said'''"), ["three-quotes@1:5"]);
    assert_eq!(rule_fixed("three-quotes", "said'''"), r"said'\,''");
}

#[test]
fn acute_accent_quote() {
    assert_eq!(fixed("don´t"), "don't");
    assert_eq!(found("don´t"), ["acute-accent-quote@1:4"]);
}

#[test]
fn dotless_accent() {
    assert_eq!(
        fixed(r#"na\"ive na\"{i}ve \^{ }i $\hat{i} \vec j$"#),
        r#"na\"{\i}ve na\"{\i}ve \^{ }i $\hat{\imath} \vec {\jmath}$"#
    );
    assert!(codes(r#"\'{\i} \'e $\hat{\imath} \hat{ij}$ \u{a}"#).is_empty());
}

#[test]
fn italic_correction() {
    assert_eq!(
        rule_fixed("italic-correction", r"{\it word\/}, and {\it a\/\/} b"),
        r"{\it word}, and {\it a\/} b"
    );
    assert_eq!(
        rule("italic-correction", r"plain\/ text"),
        ["italic-correction@1:6"]
    );
    assert!(
        rule(
            "italic-correction",
            r"{\it word\/} \textit{w\/} \emph{x\/} \foo{y\/} \begin{theorem} z\/ \end{theorem}"
        )
        .is_empty()
    );
}

#[test]
fn missing_italic_correction() {
    assert_eq!(fixed(r"{\em word} next"), r"{\em word\/} next");
    assert_eq!(
        found(r"{\itshape word}~\cite{a}"),
        ["missing-italic-correction@1:15"]
    );
    assert!(
        codes(r"{\em word}. {\em word}, {\em word\/} x \emph{word} x {\bfseries w} x {\em x}\par")
            .is_empty()
    );
}

#[test]
fn times_symbol() {
    assert_eq!(
        fixed("a 640x480 screen and 3 x 4 grid"),
        r"a 640$\times$480 screen and 3 $\times$ 4 grid"
    );
    assert!(codes("0x1F x86 2x faster v2x3").is_empty());
}

#[test]
fn math_punctuation() {
    assert_eq!(
        fixed("for $x = a,$ or $c.$ Then"),
        "for $x = a$, or $c$. Then"
    );
    assert_eq!(
        fixed("\\begin{equation}\nx = 1\n\\end{equation}.\nNext"),
        "\\begin{equation}\nx = 1.\n\\end{equation}\nNext"
    );
    assert_eq!(fixed(r"\[ x \]."), r"\[ x. \]");
    assert!(codes(r"$1,000$ $a, b$ $x$. $a!$").is_empty());
}

#[test]
fn pedantic_rules() {
    assert_eq!(
        rule("spaced-em-dash", "word --- word"),
        ["spaced-em-dash@1:6"]
    );
    assert_eq!(rule_fixed("spaced-em-dash", "word --- word"), "word---word");
    assert_eq!(rule("word-en-dash", "star--shots"), ["word-en-dash@1:5"]);
    assert_eq!(rule("script-letters", "$x_ij$"), ["script-letters@1:3"]);
    assert_eq!(rule_fixed("script-letters", "$x_ij$"), "$x_{ij}$");
    assert_eq!(
        rule("delimiter-script", "$(a+b)^2$"),
        ["delimiter-script@1:6"]
    );
    assert_eq!(
        rule("multiple-spaces", "White   is"),
        ["multiple-spaces@1:6"]
    );
    assert_eq!(rule_fixed("multiple-spaces", "White   is"), "White is");
    assert_eq!(
        rule("parenthesis-spacing", "This( an )point"),
        [
            "parenthesis-spacing@1:5",
            "parenthesis-spacing@1:6",
            "parenthesis-spacing@1:9",
            "parenthesis-spacing@1:10"
        ]
    );
    assert_eq!(
        rule("quote-punctuation", "``word.'' x"),
        ["quote-punctuation@1:7"]
    );
    assert_eq!(
        rule_fixed("quote-punctuation", "``word.'' x"),
        "``word''. x"
    );
    assert_eq!(
        rule("inline-math-dollars", "$x$"),
        ["inline-math-dollars@1:1"]
    );
    assert_eq!(rule_fixed("inline-math-dollars", "$x$"), r"\(x\)");
    assert_eq!(rule("tex-primitive", r"\vskip 1em"), ["tex-primitive@1:1"]);
}

#[test]
fn command_space_after_text_macros_the_document_defines() {
    let text = [
        r"\newcommand{\model}{LLaMA}",
        r"\newcommand*\su{\textsc{su}}",
        r"\def\eg{e.g.\ }",
        r"\newcommand{\R}{\mathbb{R}}",
        r"\newcommand{\x}[1]{#1}",
        r"\newcommand{\y}{Y\xspace}",
        r"We use \model with \su and \eg this \R and \x{a} \y b. \model{} ok \model\ ok \model.",
    ]
    .join("\n");
    assert_eq!(found(&text), ["command-space@7:8", "command-space@7:20"]);
    // Used before it is defined, it isn't known yet.
    assert!(codes("\\model with\n\\newcommand{\\model}{LLaMA}").is_empty());
}

#[test]
fn mixed_straight_and_curly_quotes() {
    assert_eq!(
        fixed(r#"we call ``in-context learning", and "lifelong learning'' here"#),
        "we call ``in-context learning'', and ``lifelong learning'' here"
    );
    assert_eq!(found(r#"thing.'" Kelly"#), ["mixed-quotes@1:7"]);
}

#[test]
fn abbreviations_before_numbers_and_references() {
    assert_eq!(
        fixed(
            r"See Fig. 3, Sec. \ref{a}, Eq. (2) and Smith et al. \cite{x} for i.i.d. data in Proc. ACL"
        ),
        r"See Fig.~3, Sec.~\ref{a}, Eq.~(2) and Smith et al.~\cite{x} for i.i.d.\ data in Proc.\ ACL"
    );
    assert!(codes("The fig. Then. No. Never. See Fig. A for it.").is_empty());
}

#[test]
fn spaces_after_inline_material() {
    assert_eq!(
        fixed(r"the value $x$ . And \textit{Guide.} \footnote{x}"),
        r"the value $x$. And \textit{Guide.}\footnote{x}"
    );
    assert!(codes(r"\section{A} \label{a} $x$ .5 and \LaTeX .").is_empty());
}
