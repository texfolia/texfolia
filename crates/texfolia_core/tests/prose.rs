use std::collections::BTreeMap;

use texfolia_core::{
    Document, Span,
    prose::{Argument, Item, Mode, ProseOptions, Role, Run, WordCounts, count_words},
};

fn document(text: &str) -> Document<u8> {
    Document::new(text.as_bytes().to_vec())
}

fn items(text: &str, mode: Mode) -> Vec<Item> {
    document(text).prose(&ProseOptions {
        mode,
        ..ProseOptions::default()
    })
}

fn words_with(text: &str, options: &ProseOptions) -> Vec<String> {
    let items = document(text).prose(options).into_iter();
    items
        .filter_map(|item| match item {
            Item::Word { span, .. } => Some(text[span.from..span.to].into()),
            _ => None,
        })
        .collect()
}

fn words(text: &str, mode: Mode) -> Vec<String> {
    let macros = BTreeMap::new();
    words_with(text, &ProseOptions { mode, macros })
}

fn runs(text: &str) -> Vec<Run> {
    document(text).prose_runs(&BTreeMap::new())
}

fn texts(text: &str) -> Vec<String> {
    runs(text).into_iter().map(|run| run.text).collect()
}

fn body(text: &str) -> String {
    format!("\\documentclass{{article}}\n\\begin{{document}}\n{text}\n\\end{{document}}")
}

#[test]
fn maps_each_word_to_its_source_accents_included() {
    let text = r#"Na\"{\i}ve caf\'e $x$ % comment
\emph{done}. {A}pple \.Z \'{q}"#;
    let found: Vec<_> = items(text, Mode::Count)
        .into_iter()
        .map(|item| match item {
            Item::Word {
                span, text: word, ..
            } => (&text[span.from..span.to], word),
            item => panic!("{item:?}"),
        })
        .collect();
    let expected = [
        (r#"Na\"{\i}ve"#, "Naïve"),
        (r"caf\'e", "café"),
        ("done", "done"),
        ("A}pple", "Apple"),
        (r"\.Z", "Ż"),
        (r"\'{q}", "q\u{301}"),
    ];
    assert_eq!(found, expected.map(|(source, word)| (source, word.into())));
}

#[test]
fn reports_roles_and_structure_in_source_order() {
    let text = r"\documentclass{report}
\title{My Title}
\begin{document}
\begin{abstract}Short.\end{abstract}
\chapter[Intro]{Introduction}
Text\footnote{Note}.
\begin{table}Cell\caption{Cap}\section{In} it\end{table}
\input{chapters/one} \input chapters/two after
\end{document}";
    let found: Vec<_> = items(text, Mode::Count)
        .into_iter()
        .map(|item| match item {
            Item::Word {
                text,
                role,
                preamble,
                ..
            } => format!("{role:?}{}:{text}", if preamble { "*" } else { "" }),
            Item::Section {
                line, level, title, ..
            } => format!("section {line} {level} {title}"),
            Item::Abstract { .. } => "abstract".into(),
            Item::Include { target, .. } => format!("include {target}"),
            Item::Document { open, .. } => format!("document {open}"),
        })
        .collect();
    assert_eq!(
        found,
        [
            "Headers*:My",
            "Headers*:Title",
            "document true",
            "abstract",
            "Text:Short",
            "section 5 1 Intro",
            "Headers:Introduction",
            "Text:Text",
            "Captions:Note",
            "Uncounted:Cell",
            "Captions:Cap",
            "section 7 2 In",
            "Uncounted:In",
            "Uncounted:it",
            "include chapters/one",
            "include chapters/two",
            "Text:after",
            "document false",
        ]
    );
}

#[test]
fn check_mode_skips_more_arguments_and_the_preamble_and_splits_words() {
    let text = body(r"A well-known \SI{3}{\meter} test with \gls{svm}, e.g. \vref{a}.");
    assert_eq!(
        words(&text, Mode::Count),
        ["A", "well-known", "3", "test", "with", "svm", "e.g", "a"]
    );
    assert_eq!(
        words(&text, Mode::Check),
        ["A", "well", "known", "test", "with", "e", "g"]
    );
}

#[test]
fn arguments_that_are_not_prose_are_skipped() {
    let text = r"\href{https://x.org}{Link text} \multicolumn{2}{c}{Cell} \cite [p.~3] {key}
\ref {key} \setlength\parindent{2pt} \newcommand\x{code} \newcommand{\y}[1]{code #1} \def\z#1{code}
\begin{tabular}{ll}a\end{tabular} \begin{theorem}[Name]b\end{theorem} \section {Title}";
    assert_eq!(
        words(text, Mode::Count),
        ["Link", "text", "Cell", "a", "b", "Title"]
    );
    let macros = [
        ("mybox", vec![Argument::Skip, Argument::Prose]),
        ("other", vec![Argument::Prose, Argument::Skip]),
        ("url", vec![]),
    ];
    let options = ProseOptions {
        mode: Mode::Count,
        macros: macros.map(|(name, kinds)| (name.into(), kinds)).into(),
    };
    assert_eq!(
        words_with(r"\mybox{key}{One} \other{Two}{key} \url{Three}", &options),
        ["One", "Two", "Three"]
    );
}

#[test]
fn material_that_is_not_prose_is_skipped() {
    let text = r"a $x$ \(x\) \[x\] $$x$$ \verb|x{| % x
\begin{align*}x\end{align*}\begin{verbatim}x {
\end{verbatim}\begin{tikzpicture}\node {x};\end{tikzpicture}
\begin{comment}x\end{comment} b";
    assert_eq!(words(text, Mode::Count), ["a", "b"]);
    // Half-typed math hides the rest of its paragraph, not of the document.
    assert_eq!(
        words("a $x y\n\nb \\[ x\n\nc", Mode::Count),
        ["a", "b", "c"]
    );
}

#[test]
fn a_brace_in_verbatim_text_does_not_hide_a_heading() {
    let text = "\\section{A \\begin{verbatim}\n{\n\\end{verbatim}}";
    assert!(matches!(items(text, Mode::Count)[0], Item::Section { .. }));
}

#[test]
fn reads_paragraphs_headings_and_footnotes_as_runs() {
    let text = r"\documentclass{article}
\title{A Study}
\begin{document}
\section{Introduction}
This is a \emph{well-known} caf\'e,
see Figure~\ref{fig:a}.% comment
Pages 1--5 are good---really.

New paragraph\footnote{A note.}, and more.
\end{document}";
    let found: Vec<_> = runs(text)
        .into_iter()
        .map(|run| (run.text, run.role, run.continued))
        .collect();
    let expected = [
        ("A Study", Role::Headers, false),
        ("Introduction", Role::Headers, false),
        (
            "This is a well-known café, see Figure 1. Pages 1–5 are good—really.",
            Role::Text,
            false,
        ),
        ("New paragraph", Role::Text, false),
        ("A note.", Role::Captions, true),
        ("and more.", Role::Text, true),
    ];
    assert_eq!(
        found,
        expected.map(|(text, role, on)| (text.into(), role, on))
    );
}

#[test]
fn math_citations_and_references_become_placeholders() {
    let text = body(
        r"Let $x^2$ and \(y\) be as in \cite[p.~5]{knuth} and \eqref{eq}, so
\begin{equation} a = b \end{equation}
holds.\label{s}\index{x}",
    );
    let run = &runs(&text)[0];
    assert_eq!(run.text, "Let X and X be as in [1] and 1, so X holds.");
    let found: Vec<_> = run
        .placeholders
        .iter()
        .map(|&placeholder| {
            let source = run.source(placeholder);
            (
                &run.text[placeholder.from..placeholder.to],
                &text[source.from..source.to],
            )
        })
        .collect();
    assert_eq!(
        found,
        [
            ("X", "$x^2$"),
            ("X", r"\(y\)"),
            ("[1]", r"\cite[p.~5]{knuth}"),
            ("1", r"\eqref{eq}"),
            ("X", r"\begin{equation} a = b \end{equation}"),
        ]
    );
    // An index entry's words are not part of the sentence.
    assert_eq!(
        texts(&body(r"A word\index{word entry} here.")),
        ["A word", "word entry here."]
    );
    // A link shows its text, and a quantity something.
    assert_eq!(
        texts(
            r"See \href{http://a.b}{the site}, \SI{3}{\meter} wide, \LaTeX{} and 5\,\% \& \ldots"
        ),
        ["See the site, X wide, LaTeX and 5 % & …"]
    );
}

#[test]
fn list_items_environments_and_table_cells_start_new_runs() {
    let text = body(
        r"Before the list:
\begin{itemize}
  \item using foo;
  \item using bar.
\end{itemize}
\begin{tabular}{ll}
One cell & two cell \\
\end{tabular}",
    );
    assert_eq!(
        texts(&text),
        [
            "Before the list:",
            "using foo;",
            "using bar.",
            "One cell",
            "two cell"
        ]
    );
}

#[test]
fn maps_text_ranges_back_to_the_source() {
    let text = body(r"A \textbf{caf\'e}  is   \emph{very} nice.");
    let run = &runs(&text)[0];
    assert_eq!(run.text, "A café is very nice.");
    let at = |word: &str| {
        let from = run.text.find(word).unwrap();
        let source = run.source(Span::new(from, from + word.len()));
        &text[source.from..source.to]
    };
    // Decoded words map to all of their source.
    assert_eq!(at("café"), r"caf\'e");
    assert_eq!(at("caf"), r"caf\'e");
    // Copied text maps exactly; markup inside a range comes with it.
    assert_eq!(at("very"), "very");
    assert_eq!(at("nice."), "nice.");
    assert_eq!(at("is very"), r"is   \emph{very");
    let from = text.find("caf").unwrap();
    assert_eq!(run.source(Span::new(2, 2)), Span::new(from, from));
}

#[test]
fn utf16_documents_use_utf16_offsets() {
    let text: Vec<u16> = r"😀 é $x$ caf\'e é".encode_utf16().collect();
    let run = Document::new(text).prose_runs(&BTreeMap::new()).remove(0);
    assert_eq!(run.text, "😀 é X café é");
    assert_eq!(run.placeholders, [Span::new(5, 6)]);
    assert_eq!(run.source(Span::new(7, 11)), Span::new(9, 15));
    assert_eq!(run.source(Span::new(12, 13)), Span::new(16, 17));
}

#[test]
fn edits_match_a_fresh_parse_and_broken_input_is_safe() {
    let tokens = [
        "word",
        "é",
        r"\'e",
        r#"\"{\i}"#,
        "-",
        ".",
        " ",
        "\n",
        "\n\n",
        "{",
        "}",
        "[",
        "]",
        "$",
        "$$",
        r"\(",
        r"\)",
        r"\[",
        "%",
        r"\\",
        r"\verb|x|",
        r"\verb|",
        r"\begin{document}",
        r"\end{document}",
        r"\begin{verbatim}",
        r"\end{verbatim}",
        r"\begin{table}",
        r"\end{table}",
        r"\begin{align}",
        r"\end{align}",
        r"\begin",
        r"\end",
        r"\section",
        r"\footnote",
        r"\title",
        r"\cite",
        r"\ref",
        r"\input",
        r"\input x",
        r"\def\x",
        r"\newcommand",
        r"\href",
        r"\index",
        r"\item",
        "&",
        "~",
        r"\",
        "😀",
    ];
    let mut state = 1u32;
    let mut random = |below: usize| {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        state as usize % below
    };
    for _ in 0..400 {
        let mut fuzz = |length| -> Vec<u16> {
            let tokens = (0..length).map(|_| tokens[random(tokens.len())]);
            tokens.collect::<String>().encode_utf16().collect()
        };
        let (start, inserted) = (fuzz(80), [fuzz(4), fuzz(4), fuzz(4)]);
        let mut edited = Document::new(start);
        for insert in inserted {
            let length = edited.text().len();
            let from = random(length + 1);
            let to = length.min(from + random(12));
            edited.replace(Span::new(from, to), &insert).unwrap();
            let fresh = Document::new(edited.text().to_vec());
            for mode in [Mode::Count, Mode::Check] {
                let options = ProseOptions {
                    mode,
                    ..ProseOptions::default()
                };
                assert_eq!(edited.prose(&options), fresh.prose(&options));
            }
            let runs = edited.prose_runs(&BTreeMap::new());
            assert_eq!(runs, fresh.prose_runs(&BTreeMap::new()));
            for run in runs {
                let span = run.span();
                assert!(span.from <= span.to && span.to <= edited.text().len());
                assert_eq!(run.source(Span::new(0, run.text.len())), span);
            }
        }
    }
}

#[test]
fn deep_nesting_does_not_overflow_the_stack() {
    let text = format!("{}x{}", r"\emph{".repeat(100_000), "}".repeat(100_000));
    assert_eq!(words(&text, Mode::Check), ["x"]);
}

fn files(files: &[(&str, &str)]) -> BTreeMap<String, Vec<u8>> {
    let files = files.iter();
    files
        .map(|&(path, text)| (path.into(), text.into()))
        .collect()
}

fn counts(text: usize, headers: usize, captions: usize) -> WordCounts {
    WordCounts {
        text,
        headers,
        captions,
    }
}

#[test]
fn counts_words_like_texcount() {
    let text = r#"\documentclass{article}
\usepackage{amsmath} preamble words
\begin{document}
We study the well-known $x^2 + y$ problem and don't stop. % not counted
\begin{equation} E = mc^2 \text{energy} \end{equation}
Inline \(a+b\) and display \[c\] math, see~\cite{knuth} and \ref{sec}.
\verb|verbatim words| \textbf{bold} Caf\'e na\"{i}ve e.g. 3.14.
\begin{verbatim}
ignored verbatim block
\end{verbatim}
\end{document}
trailing words"#;
    let count = count_words(&files(&[("main.tex", text)]), "main.tex");
    // texcount: 8 + 6 + bold, Café, naïve, e.g., 3.14.
    assert_eq!(count.counts, counts(19, 0, 0));

    let text = body(
        r"\section[Short]{An \emph{important} start}\label{s}
Text here.\footnote{Five words in a footnote.}
\begin{figure}[h]
  \includegraphics[width=\linewidth]{a.png}
  Float body words.
  \caption{A caption here.}
\end{figure}
\begin{tabular}{ll} Cell one & Cell two \\[2pt] \end{tabular}",
    );
    let count = count_words(&files(&[("main.tex", &text)]), "main.tex");
    assert_eq!(count.counts, counts(2, 3, 8));
    let section = &count.sections[0];
    assert_eq!(
        (section.title.as_str(), section.level, section.line),
        ("Short", Some(2), 3)
    );
}

#[test]
fn counts_follow_includes_by_file_and_section() {
    let files = files(&[
        (
            "main.tex",
            r"\documentclass{report}
\title{Two words}
\begin{document}
\begin{abstract} One two three. \end{abstract}
\chapter{Intro}
Main text.
\input{chapters/one}
\include{missing}
\end{document}",
        ),
        (
            "chapters/one.tex",
            r"More words here.
\section{Nested}
\input{../main}
Last.",
        ),
        ("unused.tex", "Not part of the document."),
    ]);
    let count = count_words(&files, "main.tex");
    assert_eq!(count.counts, counts(9, 5, 0));
    let found: Vec<_> = count
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.counts))
        .collect();
    assert_eq!(
        found,
        [
            ("main.tex", counts(5, 4, 0)),
            ("chapters/one.tex", counts(4, 1, 0))
        ]
    );
    let found: Vec<_> = count
        .sections
        .iter()
        .map(|section| {
            let words = section.counts.text + section.counts.headers;
            (
                section.title.as_str(),
                section.path.as_str(),
                section.line,
                words,
            )
        })
        .collect();
    assert_eq!(
        found,
        [
            ("Front matter", "main.tex", 1, 6),
            ("Intro", "main.tex", 5, 6),
            ("Nested", "chapters/one.tex", 2, 2)
        ]
    );
    assert_eq!(count_words(&files, "unused.tex").counts, counts(5, 0, 0));
    assert_eq!(count_words(&files, "other.tex").counts, counts(0, 0, 0));
}
