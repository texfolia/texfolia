use texfolia_core::{Document, SyntaxKind, SyntaxNode};

/// The tree as `Kind(children…)`, with the source of leaves.
fn outline(source: &str) -> String {
    let document = Document::new(source.as_bytes().to_vec());
    let nodes = document.syntax();
    check(source, &nodes);
    write(source, &nodes, 0, nodes.len())
}

fn write(source: &str, nodes: &[SyntaxNode], mut index: usize, end: usize) -> String {
    let mut out = Vec::new();
    while index < end {
        let node = nodes[index];
        let name = &source[node.name.from..node.name.to];
        out.push(if node.next > index + 1 {
            let children = write(source, nodes, index + 1, node.next);
            format!("{:?}{name:?}({children})", node.kind).replace("\"\"", "")
        } else {
            format!(
                "{:?} {:?}",
                node.kind,
                &source[node.span.from..node.span.to]
            )
        });
        index = node.next;
    }
    out.join(", ")
}

/// Siblings cover their parent's insides without gaps, all the way down.
fn check(source: &str, nodes: &[SyntaxNode]) {
    fn walk(nodes: &[SyntaxNode], mut index: usize, end: usize, mut at: usize) -> usize {
        while index < end {
            let node = nodes[index];
            assert_eq!(node.span.from, at, "{node:?}");
            assert!(node.next > index && node.next <= end, "{node:?}");
            if node.next > index + 1 {
                let first = nodes[index + 1].span.from;
                let last = walk(nodes, index + 1, node.next, first);
                assert_eq!(last, node.inner.to, "{node:?}");
                assert!(first <= node.inner.from, "{node:?}");
            }
            at = node.span.to;
            index = node.next;
        }
        at
    }
    assert_eq!(walk(nodes, 0, nodes.len(), 0), source.len());
}

#[test]
fn commands_own_their_arguments() {
    assert_eq!(
        outline(r"\section*[Short]{A \emph{b}}\label{x} \item[a]{b}"),
        concat!(
            r#"Command"section"(Option(Text "Short"), Group(Text "A ", Command"emph"(Group(Text "b")))), "#,
            r#"Command"label"(Group(Text "x")), Space " ", "#,
            r#"Command"item"(Option(Text "a")), Group(Text "b")"#
        )
    );
    // Only as many as a known command takes, and only right after it.
    assert_eq!(
        outline(r"\textbf{a}{b} \emph {c} [d]"),
        concat!(
            r#"Command"textbf"(Group(Text "a")), Group(Text "b"), Space " ", "#,
            r#"Command "\\emph", Space " ", Group(Text "c"), Space " ", Text "[d]""#
        )
    );
}

#[test]
fn environments_own_their_arguments_and_body() {
    assert_eq!(
        outline("\\begin{tabular}[t]{ll}\na & b \\\\[2pt]\n\\end{tabular}"),
        concat!(
            r#"Environment"tabular"(Option(Text "t"), Group(Text "ll"), Newline "\n", "#,
            r#"Text "a & b ", LineBreak(Option(Text "2pt")), Newline "\n")"#
        )
    );
    assert_eq!(
        outline("\\begin{center}{\\large x}\\end{center}"),
        r#"Environment"center"(Group(Command "\\large", Space " ", Text "x"))"#
    );
    assert_eq!(
        outline("\\begin{verbatim}\n% {\n\\end{x}\n\\end{verbatim}"),
        r#"Environment"verbatim"(Verbatim "\n% {\n\\end{x}\n")"#
    );
}

#[test]
fn white_space_tells_lines_from_paragraphs() {
    assert_eq!(
        outline("one two  \r\n  three \n \n\nfour % note\n"),
        concat!(
            r#"Text "one two  ", Newline "\r\n  ", Text "three", Blank " \n \n\n", "#,
            r#"Text "four ", Comment "% note", Newline "\n""#
        )
    );
}

#[test]
fn accents_take_a_letter_or_group() {
    assert_eq!(
        outline(r#"\'ecole \"{o} \% \\*[1em]"#),
        concat!(
            r#"Accent "\\'e", Text "cole ", Accent(Group(Text "o")), Space " ", "#,
            r#"Escape "\\%", Space " ", LineBreak(Option(Text "1em"))"#
        )
    );
}

#[test]
fn unmatched_delimiters_are_stray() {
    assert_eq!(
        outline("$5 {a\n\n\\begin{itemize} b} [c"),
        concat!(
            r#"Stray "$", Text "5 ", Stray "{", Text "a", Blank "\n\n", "#,
            r#"Stray "\\begin{itemize}", Space " ", Text "b} [c""#
        )
    );
    assert_eq!(
        outline(r"\begin{a}{\end{a}\)\end{b}"),
        r#"Environment"a"(Stray "{"), Stray "\\)", Stray "\\end{b}""#
    );
}

#[test]
fn a_plain_bracket_does_not_hide_later_options() {
    assert_eq!(
        outline(r"On [0,1) see \cite[p.~2]{k}."),
        r#"Text "On [0,1) see ", Command"cite"(Option(Text "p.~2"), Group(Text "k")), Text ".""#
    );
}

#[test]
fn covers_random_sources() {
    let pieces = [
        "a",
        "word ",
        " ",
        "\n",
        "\n\n",
        "\r\n",
        "\\",
        "{",
        "}",
        "[",
        "]",
        "$",
        "$$",
        "%",
        "~",
        "*",
        "\\\\",
        "\\textbf{",
        "\\item",
        "\\begin{itemize}",
        "\\end{itemize}",
        "\\begin{align}",
        "\\end{align}",
        "\\begin{verbatim}",
        "\\end{verbatim}",
        "\\begin{tabular}",
        "\\[",
        "\\]",
        "\\(",
        "\\)",
        "\\verb|",
        "\\'",
        "é",
    ];
    let mut seed = 507_u32;
    for _ in 0..20_000 {
        let mut next = || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as usize
        };
        let length = next() % 24;
        let source: String = (0..length).map(|_| pieces[next() % pieces.len()]).collect();
        let nodes = Document::new(source.as_bytes().to_vec()).syntax();
        check(&source, &nodes);
        assert!(
            nodes
                .iter()
                .all(|node| node.kind != SyntaxKind::Stray || node.inner.from == node.inner.to)
        );
    }
}
