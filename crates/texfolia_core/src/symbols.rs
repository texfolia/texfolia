use alloc::{string::String, vec::Vec};

use crate::{
    Document, Event, EventKind, Span, Unit,
    text::{ascii, at, is_js_space},
};

/// A symbol key with its unit span in the document.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SymbolAt {
    pub key: String,
    pub span: Span,
}

/// An include-like directive (`\input`, `\include`, `\includegraphics`, `\bibliography`, `\addbibresource`).
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IncludeSymbol {
    pub command: &'static str,
    pub key: String,
    pub span: Span,
}

/// One outline marker in document order: either a section heading or an `\input`/`\include`.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum OutlineItem {
    Section {
        line: usize,
        level: u8,
        title: String,
    },
    Include {
        target: String,
    },
}

/// Extracted project-analysis symbols and outline markers for one LaTeX document.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct DocumentSymbols {
    pub labels: Vec<String>,
    pub citations: Vec<SymbolAt>,
    pub references: Vec<SymbolAt>,
    pub includes: Vec<IncludeSymbol>,
    pub graphics_paths: Vec<String>,
    pub packages: Vec<String>,
    /// Commands the document defines, with their backslash.
    pub commands: Vec<String>,
    pub outline: Vec<OutlineItem>,
}

const SECTION_COMMANDS: [&[u8]; 7] = [
    b"part",
    b"chapter",
    b"section",
    b"subsection",
    b"subsubsection",
    b"paragraph",
    b"subparagraph",
];

/// Cached symbols extracted from one chunk's events, with chunk-relative offsets.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub(crate) struct ChunkSymbols {
    pub labels: Vec<String>,
    pub citations: Vec<SymbolAt>,
    pub references: Vec<SymbolAt>,
    pub includes: Vec<IncludeSymbol>,
    pub graphics_paths: Vec<String>,
    pub packages: Vec<String>,
    pub commands: Vec<String>,
    pub outline: Vec<ChunkOutlineItem>,
    /// Furthest text offset read when extracting this chunk's symbols, relative to `chunk.start`.
    pub read_rel: usize,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) enum ChunkOutlineItem {
    Section {
        /// Command start offset relative to `chunk.start`.
        offset: usize,
        level: u8,
        title: String,
    },
    Include {
        target: String,
    },
}

pub(crate) fn extract_chunk_symbols<U: Unit>(
    text: &[U],
    chunk_start: usize,
    events: &[Event],
) -> ChunkSymbols {
    let mut out = ChunkSymbols::default();
    let mut max_read = chunk_start;

    for event in events {
        if event.kind != EventKind::Command {
            continue;
        }
        let abs_from = chunk_start + event.span.from;
        let abs_to = chunk_start + event.span.to;
        if abs_from + 1 >= abs_to || abs_to > text.len() {
            continue;
        }
        max_read = max_read.max(abs_to);
        let raw_name = &text[abs_from + 1..abs_to];
        let mut buf = [0u8; 32];
        let Some(full_name) = ascii(raw_name, &mut buf) else {
            continue;
        };
        let (base_name, starred) = match full_name.strip_suffix(b"*") {
            Some(stripped) => (stripped, true),
            None => (full_name, false),
        };
        if base_name.is_empty() {
            continue;
        }

        if !starred && base_name == b"graphicspath" {
            let read_end = extract_graphics_path(text, abs_to, &mut out.graphics_paths);
            max_read = max_read.max(read_end);
            continue;
        }

        if matches!(
            base_name,
            b"newcommand" | b"renewcommand" | b"providecommand" | b"DeclareMathOperator"
        ) {
            let (command, read_end) = defined_command(text, abs_to);
            max_read = max_read.max(read_end);
            out.commands.extend(command);
            continue;
        }

        // Outline sections: \part, \chapter, \section, \subsection, \subsubsection, \paragraph, \subparagraph
        if let Some(level) = section_level(base_name) {
            let (title, read_end) = extract_section_title(text, abs_to, base_name);
            max_read = max_read.max(read_end);
            if let Some(title) = title {
                out.outline.push(ChunkOutlineItem::Section {
                    offset: event.span.from,
                    level,
                    title,
                });
            }
            continue;
        }

        // Outline includes (\input / \include) may be braced or unbraced (\input foo).
        let is_input_or_include = matches!(base_name, b"input" | b"include");
        if is_input_or_include {
            let (target, read_end) = extract_outline_include(text, abs_to, base_name == b"input");
            max_read = max_read.max(read_end);
            if let Some(target) = target {
                out.outline.push(ChunkOutlineItem::Include { target });
            }
        }

        // Project-analysis single-line braced commands:
        // \cmd [opt1] [opt2] {arg1, arg2}
        if let Some(kind) = classify_symbol_command(base_name, starred) {
            let (arg, read_end) = scan_command_arg(text, abs_to);
            max_read = max_read.max(read_end);
            if let Some((arg_from, arg_to)) = arg {
                emit_comma_separated(text, chunk_start, arg_from, arg_to, kind, &mut out);
            }
        }
    }

    out.read_rel = max_read.saturating_sub(chunk_start);
    out
}

impl<U: Unit> Document<U> {
    /// Extracts labels, references, citations, includes, graphics paths,
    /// packages, and outline markers from the document's per-chunk cached symbols.
    ///
    /// Requires a document that keeps its events: `Document::new` or `Document::for_syntax`.
    pub fn symbols(&self) -> DocumentSymbols {
        let mut out = DocumentSymbols::default();
        for chunk in &self.chunks {
            let start = chunk.start;
            let syms = &chunk.symbols;
            out.labels.extend(syms.labels.iter().cloned());
            out.citations
                .extend(syms.citations.iter().map(|s| SymbolAt {
                    key: s.key.clone(),
                    span: s.span.offset(start),
                }));
            out.references
                .extend(syms.references.iter().map(|s| SymbolAt {
                    key: s.key.clone(),
                    span: s.span.offset(start),
                }));
            out.includes
                .extend(syms.includes.iter().map(|inc| IncludeSymbol {
                    command: inc.command,
                    key: inc.key.clone(),
                    span: inc.span.offset(start),
                }));
            out.graphics_paths
                .extend(syms.graphics_paths.iter().cloned());
            out.packages.extend(syms.packages.iter().cloned());
            out.commands.extend(syms.commands.iter().cloned());
            out.outline
                .extend(syms.outline.iter().map(|item| match item {
                    ChunkOutlineItem::Section {
                        offset,
                        level,
                        title,
                    } => OutlineItem::Section {
                        line: self.lines.line_at(start + *offset),
                        level: *level,
                        title: title.clone(),
                    },
                    ChunkOutlineItem::Include { target } => OutlineItem::Include {
                        target: target.clone(),
                    },
                }));
        }
        out
    }
}

#[derive(Clone, Copy)]
enum SymbolCommand {
    Label,
    Reference,
    Citation,
    Package,
    Include(&'static str),
}

pub(crate) fn section_level(name: &[u8]) -> Option<u8> {
    SECTION_COMMANDS
        .iter()
        .position(|&cmd| cmd == name)
        .map(|i| i as u8)
}

fn classify_symbol_command(base: &[u8], starred: bool) -> Option<SymbolCommand> {
    if !starred && base == b"label" {
        return Some(SymbolCommand::Label);
    }
    if !starred && (base == b"usepackage" || base == b"RequirePackage") {
        return Some(SymbolCommand::Package);
    }
    if is_ref_command(base) {
        return Some(SymbolCommand::Reference);
    }
    if is_cite_command(base) {
        return Some(SymbolCommand::Citation);
    }
    match base {
        b"input" => Some(SymbolCommand::Include("input")),
        b"include" => Some(SymbolCommand::Include("include")),
        b"includegraphics" => Some(SymbolCommand::Include("includegraphics")),
        b"bibliography" => Some(SymbolCommand::Include("bibliography")),
        b"addbibresource" => Some(SymbolCommand::Include("addbibresource")),
        _ => None,
    }
}

fn is_ref_command(base: &[u8]) -> bool {
    let mut lower = [0u8; 32];
    if base.len() > lower.len() {
        return false;
    }
    for (dst, &src) in lower.iter_mut().zip(base) {
        *dst = src.to_ascii_lowercase();
    }
    matches!(
        &lower[..base.len()],
        b"ref" | b"eqref" | b"autoref" | b"pageref" | b"cref"
    )
}

pub(crate) fn is_cite_command(base: &[u8]) -> bool {
    if base.len() > 32 || !base.iter().all(|b| b.is_ascii_alphabetic()) {
        return false;
    }
    let mut lower = [0u8; 32];
    for (dst, &src) in lower.iter_mut().zip(base) {
        *dst = src.to_ascii_lowercase();
    }
    let s = &lower[..base.len()];
    if s == b"nocite" {
        return true;
    }
    s.windows(4).any(|w| w == b"cite")
}

/// Skips whitespace and `% ...` comments (up to newline).
fn skip_ws<U: Unit>(text: &[U], mut i: usize) -> usize {
    while i < text.len() {
        let c = text[i].code();
        if is_js_space(c) {
            i += 1;
        } else if c == u32::from(b'%') {
            i += 1;
            while i < text.len() && !matches!(text[i].code(), 10 | 13) {
                i += 1;
            }
        } else {
            break;
        }
    }
    i
}

/// Scans a balanced `[...]` or `{...}` group starting at `start`, skipping `%` comments.
/// Returns `(content_from, content_to, end_after_close)`.
fn scan_balanced<U: Unit>(
    text: &[U],
    start: usize,
    open: u8,
    close: u8,
) -> Option<(usize, usize, usize)> {
    if at(text, start) != u32::from(open) {
        return None;
    }
    let mut depth = 1usize;
    let mut i = start + 1;
    while i < text.len() && depth > 0 {
        let c = text[i].code();
        if c == u32::from(b'\\') {
            i += 2;
            continue;
        }
        if c == u32::from(b'%') {
            i += 1;
            while i < text.len() && !matches!(text[i].code(), 10 | 13) {
                i += 1;
            }
            continue;
        }
        if c == u32::from(open) {
            depth += 1;
        } else if c == u32::from(close) {
            depth -= 1;
            if depth == 0 {
                return Some((start + 1, i, i + 1));
            }
        }
        i += 1;
    }
    None
}

/// Scans `\cmd [opt1] [opt2] {arg}` matching the single-line braced argument rule of `scanFile`.
/// Returns `(Option<(arg_from, arg_to)>, furthest_read_offset)`.
fn scan_command_arg<U: Unit>(text: &[U], from: usize) -> (Option<(usize, usize)>, usize) {
    let mut i = skip_ws(text, from);
    for _ in 0..2 {
        if at(text, i) != u32::from(b'[') {
            break;
        }
        let mut j = i + 1;
        while j < text.len() {
            let c = text[j].code();
            if c == u32::from(b']') {
                i = skip_ws(text, j + 1);
                break;
            }
            if matches!(c, 10 | 13) {
                return (None, j + 1);
            }
            j += 1;
        }
        if j >= text.len() {
            return (None, text.len());
        }
    }
    if at(text, i) != u32::from(b'{') {
        return (None, (i + 1).min(text.len()));
    }
    let arg_from = i + 1;
    let mut j = arg_from;
    while j < text.len() {
        let c = text[j].code();
        if c == u32::from(b'}') {
            return (Some((arg_from, j)), j + 1);
        }
        if matches!(c, 10 | 13 | 123) {
            // `{`, `\n`, `\r` not allowed in single-line braced symbol argument
            return (None, j + 1);
        }
        if c == u32::from(b'%') {
            // Masked comment: rest of line is comment, so no closing `}` on this line
            return (None, j + 1);
        }
        j += 1;
    }
    (None, text.len())
}

fn emit_comma_separated<U: Unit>(
    text: &[U],
    chunk_start: usize,
    arg_from: usize,
    arg_to: usize,
    kind: SymbolCommand,
    out: &mut ChunkSymbols,
) {
    let mut part_start = arg_from;
    let mut i = arg_from;
    while i <= arg_to {
        if i == arg_to || text[i].code() == u32::from(b',') {
            let mut from = part_start;
            let mut to = i;
            while from < to && is_js_space(text[from].code()) {
                from += 1;
            }
            while to > from && is_js_space(text[to - 1].code()) {
                to -= 1;
            }
            if from < to {
                let key = U::to_string(&text[from..to]);
                let span = Span::new(from - chunk_start, to - chunk_start);
                match kind {
                    SymbolCommand::Label => out.labels.push(key),
                    SymbolCommand::Reference => out.references.push(SymbolAt { key, span }),
                    SymbolCommand::Citation => out.citations.push(SymbolAt { key, span }),
                    SymbolCommand::Package => out.packages.push(key),
                    SymbolCommand::Include(command) => {
                        out.includes.push(IncludeSymbol { command, key, span })
                    }
                }
            }
            part_start = i + 1;
        }
        i += 1;
    }
}

/// The command in `\newcommand{\name}` or `\newcommand\name`, and how far it
/// read.
fn defined_command<U: Unit>(text: &[U], from: usize) -> (Option<String>, usize) {
    let mut start = skip_ws(text, from);
    if at(text, start) == 123 {
        start = skip_ws(text, start + 1);
    }
    let mut end = start + 1;
    while matches!(at(text, end), 64..=90 | 97..=122) {
        end += 1;
    }
    let command =
        (at(text, start) == 92 && end > start + 1).then(|| U::to_string(&text[start..end]));
    (command, (end + 1).min(text.len()))
}

fn extract_graphics_path<U: Unit>(text: &[U], from: usize, out: &mut Vec<String>) -> usize {
    let i = skip_ws(text, from);
    let Some((body_from, body_to, end_after)) = scan_balanced(text, i, b'{', b'}') else {
        return text.len();
    };
    let mut cur = skip_ws(text, body_from);
    while cur < body_to {
        if at(text, cur) != u32::from(b'{') {
            break;
        }
        let dir_start = cur + 1;
        let mut dir_end = dir_start;
        while dir_end < body_to {
            let c = text[dir_end].code();
            if c == u32::from(b'}') {
                break;
            }
            if matches!(c, 10 | 13 | 123) {
                return end_after;
            }
            dir_end += 1;
        }
        if dir_end >= body_to || at(text, dir_end) != u32::from(b'}') {
            return end_after;
        }
        let raw = U::to_string(&text[dir_start..dir_end]);
        let mut cleaned = raw.trim();
        while let Some(rest) = cleaned.strip_prefix("./") {
            cleaned = rest;
        }
        let mut dir = String::from(cleaned);
        if !dir.is_empty() && !dir.ends_with('/') {
            dir.push('/');
        }
        out.push(dir);
        cur = skip_ws(text, dir_end + 1);
    }
    end_after
}

/// A heading's title from its source, or the command's name if it has none.
pub(crate) fn heading_title<U: Unit>(text: &[U], span: Span, command: &[u8]) -> String {
    let title = clean_heading_title(&strip_comments(text, span.from, span.to));
    if title.is_empty() {
        String::from_utf8_lossy(command).into_owned()
    } else {
        title
    }
}

fn extract_section_title<U: Unit>(
    text: &[U],
    from: usize,
    fallback: &[u8],
) -> (Option<String>, usize) {
    let mut start = skip_ws(text, from);
    let short = scan_balanced(text, start, b'[', b']');
    if let Some((_, _, end)) = short {
        start = skip_ws(text, end);
    } else if at(text, start) == u32::from(b'[') {
        return (None, text.len());
    }
    let Some(value) = scan_balanced(text, start, b'{', b'}') else {
        return (
            None,
            if at(text, start) == u32::from(b'{') {
                text.len()
            } else {
                (start + 1).min(text.len())
            },
        );
    };
    let raw = match short {
        Some((from, to, _)) => Span::new(from, to),
        None => Span::new(value.0, value.1),
    };
    let title = heading_title(text, raw, fallback);
    (Some(title), value.2)
}

pub(crate) fn extract_outline_include<U: Unit>(
    text: &[U],
    from: usize,
    allow_unbraced: bool,
) -> (Option<String>, usize) {
    let mut start = skip_ws(text, from);
    if let Some((_, _, end)) = scan_balanced(text, start, b'[', b']') {
        start = skip_ws(text, end);
    } else if at(text, start) == u32::from(b'[') {
        return (None, text.len());
    }
    if let Some((v_from, v_to, end_after)) = scan_balanced(text, start, b'{', b'}') {
        let target = strip_comments(text, v_from, v_to);
        return (Some(String::from(target.trim())), end_after);
    }
    if at(text, start) == u32::from(b'{') {
        return (None, text.len());
    }
    if allow_unbraced && start < text.len() {
        let mut end = start;
        while end < text.len() {
            let c = text[end].code();
            if is_js_space(c) || matches!(c, 37 | 123 | 125) {
                break;
            }
            end += 1;
        }
        if end > start {
            return (
                Some(U::to_string(&text[start..end])),
                (end + 1).min(text.len()),
            );
        }
    }
    (None, (start + 1).min(text.len()))
}

fn strip_comments<U: Unit>(text: &[U], from: usize, to: usize) -> String {
    let mut kept = Vec::with_capacity(to - from);
    let mut i = from;
    while i < to {
        match text[i].code() {
            // A backslash keeps what follows it, such as `\%`.
            92 => {
                kept.extend_from_slice(&text[i..(i + 2).min(to)]);
                i += 2;
            }
            37 => {
                while i < to && !matches!(text[i].code(), 10 | 13) {
                    i += 1;
                }
            }
            _ => {
                kept.push(text[i]);
                i += 1;
            }
        }
    }
    U::to_string(&kept)
}

/// Strips `\command* ` and `{}` from a heading title, matching `outline.ts`.
fn clean_heading_title(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = String::with_capacity(raw.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 1 < bytes.len() && bytes[i + 1].is_ascii_alphabetic() {
            i += 2;
            while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
                i += 1;
            }
            if i < bytes.len() && bytes[i] == b'*' {
                i += 1;
            }
            while i < bytes.len() {
                let ch = raw[i..].chars().next().unwrap();
                if is_js_space(ch as u32) {
                    i += ch.len_utf8();
                } else {
                    break;
                }
            }
            continue;
        }
        if bytes[i] == b'{' || bytes[i] == b'}' {
            i += 1;
            continue;
        }
        let ch = raw[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    String::from(out.trim())
}

#[cfg(test)]
mod tests {
    use alloc::vec;

    use super::*;

    fn utf16(s: &str) -> Vec<u16> {
        s.encode_utf16().collect()
    }

    #[test]
    fn extracts_symbols_and_ignores_comments_and_verbatim() {
        let src = concat!(
            "\\usepackage{amsmath, graphicx}\n",
            "\\newcommand{\\vect}[1]{#1}\\DeclareMathOperator*\\argmax{arg max}\n",
            "% \\newcommand{\\ignored}{}\n",
            "\\graphicspath{{figures/}{./images/}}\n",
            "% \\graphicspath{{ignored/}}\n",
            "% \\includegraphics{ignored.png}\n",
            "\\begin{verbatim}\n",
            "\\section{Not A Section}\n",
            "\\label{not:a:label}\n",
            "\\end{verbatim}\n",
            "\\section[Short]{Long \\textbf{Heading}}\n",
            "\\label{sec:intro}\n",
            "See \\ref{sec:intro} and \\citep[p. 1]{knuth1984, lamport1994}.\n",
            "\\includegraphics[width=\\linewidth]{plot}\n",
            "\\input{chapters/one}\n",
            "\\input chapters/two\n",
        );
        let doc = Document::new(utf16(src));
        let syms = doc.symbols();
        assert_eq!(syms.packages, vec!["amsmath", "graphicx"]);
        assert_eq!(syms.commands, vec!["\\vect", "\\argmax"]);
        assert_eq!(syms.graphics_paths, vec!["figures/", "images/"]);
        assert_eq!(syms.labels, vec!["sec:intro"]);
        assert_eq!(syms.references.len(), 1);
        assert_eq!(syms.references[0].key, "sec:intro");
        assert_eq!(
            syms.citations
                .iter()
                .map(|c| c.key.as_str())
                .collect::<Vec<_>>(),
            vec!["knuth1984", "lamport1994"]
        );
        assert_eq!(
            syms.includes
                .iter()
                .map(|inc| (inc.command, inc.key.as_str()))
                .collect::<Vec<_>>(),
            vec![("includegraphics", "plot"), ("input", "chapters/one")]
        );
        assert_eq!(
            syms.outline,
            vec![
                OutlineItem::Section {
                    line: 11,
                    level: 2,
                    title: String::from("Short"),
                },
                OutlineItem::Include {
                    target: String::from("chapters/one"),
                },
                OutlineItem::Include {
                    target: String::from("chapters/two"),
                },
            ]
        );
    }

    #[test]
    fn updates_incrementally_after_replace() {
        let initial = "\\section{First}\n\\label{a}\n";
        let mut doc = Document::new(utf16(initial));
        assert_eq!(doc.symbols().labels, vec!["a"]);

        let addition = "\\subsection{Second}\n\\label{b}\n";
        let end = doc.text().len();
        doc.replace(Span::new(end, end), &utf16(addition)).unwrap();
        let syms = doc.symbols();
        assert_eq!(syms.labels, vec!["a", "b"]);
        assert_eq!(syms.outline.len(), 2);
        assert_eq!(
            syms.outline[1],
            OutlineItem::Section {
                line: 3,
                level: 3,
                title: String::from("Second"),
            }
        );
    }

    #[test]
    fn cached_chunk_symbols_match_fresh_parse_across_chunks() {
        let mut src = String::from("\\section{Start}\n\\label{l0}\n");
        for i in 1..60 {
            src.push_str(&alloc::format!(
                "Paragraph {i} with some filler text to span multiple checkpoints and \\ref{{l{}}} and \\cite{{k{i}}}.\n",
                i - 1
            ));
            if i % 10 == 0 {
                src.push_str(&alloc::format!("\\section{{Sec {i}}}\n\\label{{l{i}}}\n"));
            }
        }
        let mut doc = Document::new(utf16(&src));
        assert_eq!(doc.symbols(), Document::new(utf16(&src)).symbols());

        let insert = "\\subsection{Inserted}\nLine 2\nLine 3\n";
        let pos = src.find("\\label{l0}").unwrap();
        doc.replace(Span::new(pos, pos), &utf16(insert)).unwrap();
        src.insert_str(pos, insert);
        assert_eq!(doc.symbols(), Document::new(utf16(&src)).symbols());

        let mid = src.find("Paragraph 30").unwrap();
        let edit = "\\label{mid} ";
        doc.replace(Span::new(mid, mid), &utf16(edit)).unwrap();
        src.insert_str(mid, edit);
        assert_eq!(doc.symbols(), Document::new(utf16(&src)).symbols());
    }
}
