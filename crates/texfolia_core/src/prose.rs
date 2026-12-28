//! The prose of a document: its words, headings and includes, and its text as
//! runs a grammar checker can read, all mapped to the source.
//!
//! One walk over the [syntax tree](crate::syntax) finds everything, so what
//! counts as math, a comment, a group or an argument is the parser's call.

mod count;
mod macros;
mod runs;

use alloc::{
    collections::BTreeMap,
    string::{String, ToString},
    vec::Vec,
};

pub use count::{WordCount, WordCountFile, WordCountSection, WordCounts, count_words};
use runs::Runs;
pub use runs::{Run, Segment};
use unicode_normalization::char::compose;

use crate::{
    Document, EnvironmentKind, Span, SyntaxKind, SyntaxNode, Unit,
    scanner::environment_kind,
    symbols::{extract_outline_include, heading_title, is_cite_command, section_level},
    text::{ascii, at, is_js_space, is_word},
};

/// Where prose is. The first three are texcount's counts.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
#[repr(u8)]
pub enum Role {
    #[default]
    Text,
    Headers,
    /// Captions and footnotes.
    Captions,
    /// What texcount leaves out, such as float bodies and table cells.
    Uncounted,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum Mode {
    /// texcount's rules: every word is reported whole, wherever it is.
    #[default]
    Count,
    /// For spelling and grammar. Arguments that hold keys, units or code are
    /// skipped too, words outside the document body are dropped unless they
    /// are typeset from the preamble, and `well-known` is two words.
    Check,
}

/// How to read a macro's required arguments. Optional ones are skipped, and
/// arguments after the listed ones are prose.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Argument {
    Prose,
    Skip,
}

#[derive(Clone, Debug, Default)]
pub struct ProseOptions {
    pub mode: Mode,
    /// Macros that replace built-in ones of the same name.
    pub macros: BTreeMap<String, Vec<Argument>>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Item {
    Word {
        /// The word's source, accent commands included.
        span: Span,
        /// The word as typeset: `caf\'e` is `café`.
        text: String,
        role: Role,
        /// It is typeset from the preamble, as `\title` is, so it counts even
        /// though it is outside the document body.
        preamble: bool,
    },
    Section {
        from: usize,
        line: usize,
        /// 0 for `\part` to 6 for `\subparagraph`.
        level: u8,
        title: String,
    },
    /// The heading that `\begin{abstract}` typesets.
    Abstract { from: usize },
    /// `\input`, `\include` or `\subfile`.
    Include { from: usize, target: String },
    /// `\begin{document}` or `\end{document}`.
    Document { from: usize, open: bool },
}

impl<U: Unit> Document<U> {
    /// The document's words and structure in source order. Empty unless the
    /// document keeps its events.
    pub fn prose(&self, options: &ProseOptions) -> Vec<Item> {
        Walker::new(self, options, None).walk().0
    }

    /// [`Document::prose`] for counting: words have no text.
    fn prose_without_text(&self) -> Vec<Item> {
        let options = ProseOptions::default();
        let mut walker = Walker::new(self, &options, None);
        walker.word_text = false;
        walker.walk().0
    }

    /// The document's prose as plain text: paragraphs, headings, captions,
    /// footnotes, list items and table cells. Read in [`Mode::Check`].
    pub fn prose_runs(&self, macros: &BTreeMap<String, Vec<Argument>>) -> Vec<Run> {
        let options = ProseOptions {
            mode: Mode::Check,
            macros: macros.clone(),
        };
        Walker::new(self, &options, Some(Runs::default())).walk().1
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
struct Context {
    role: Role,
    preamble: bool,
}

/// An argument as the walker reads it.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Read {
    Skip,
    Prose,
    Heading,
    Caption,
    Title,
}

impl From<Argument> for Read {
    fn from(argument: Argument) -> Self {
        match argument {
            Argument::Prose => Self::Prose,
            Argument::Skip => Self::Skip,
        }
    }
}

/// The arguments still to come after a command or `\begin`.
#[derive(Clone, Copy)]
struct Pending<'a> {
    arguments: &'a [Read],
    /// Where the command starts, if skipping what it typesets leaves a
    /// placeholder.
    placeholder: Option<usize>,
}

struct Frame<'a> {
    /// The index of the first node after the open one.
    end: usize,
    kind: SyntaxKind,
    document: bool,
    close: Span,
    /// Closing it ends the word: its role differs from what's around it.
    apart: bool,
    outer: Context,
    pending: Option<Pending<'a>>,
}

struct Walker<'a, U> {
    document: &'a Document<U>,
    text: &'a [U],
    nodes: Vec<SyntaxNode>,
    check: bool,
    macros: BTreeMap<&'a str, Vec<Read>>,
    /// What check mode reads, besides text typeset from the preamble.
    body: Span,
    context: Context,
    word: Option<(Span, Context)>,
    skip_to: usize,
    items: Vec<Item>,
    /// Whether words need their text.
    word_text: bool,
    runs: Option<Runs>,
}

impl<'a, U: Unit> Walker<'a, U> {
    fn new(document: &'a Document<U>, options: &'a ProseOptions, runs: Option<Runs>) -> Self {
        let text = document.text();
        let nodes = document.syntax();
        let check = options.mode == Mode::Check;
        let mut body = Span::new(0, text.len());
        if check
            && let Some(node) = nodes
                .iter()
                .find(|node| starts(text, node) && is_document(text, node))
        {
            body = node.inner;
            if node.kind == SyntaxKind::Stray {
                body.to = text.len();
            }
        }
        Self {
            document,
            text,
            nodes,
            check,
            macros: options
                .macros
                .iter()
                .map(|(name, arguments)| {
                    let arguments = arguments.iter().map(|&argument| argument.into());
                    (name.as_str(), arguments.collect())
                })
                .collect(),
            body,
            context: Context::default(),
            word: None,
            skip_to: 0,
            items: Vec::new(),
            word_text: true,
            runs,
        }
    }

    fn walk(mut self) -> (Vec<Item>, Vec<Run>) {
        // Borrowed apart from the walker, which changes as they are read.
        let nodes = core::mem::take(&mut self.nodes);
        let macros = core::mem::take(&mut self.macros);
        let mut open: Vec<Frame<'_>> = Vec::new();
        let mut pending: Option<Pending<'_>> = None;
        let mut index = 0;
        loop {
            while let Some(frame) = open.pop_if(|frame| frame.end == index) {
                self.close(&frame);
                pending = frame.pending;
            }
            let Some(&node) = nodes.get(index) else {
                break;
            };
            if node.span.to <= self.skip_to {
                index = node.next;
                continue;
            }
            let end = open.last().map_or(nodes.len(), |frame| frame.end);
            let before = pending.take();
            let mut frame = Frame {
                end: node.next,
                kind: node.kind,
                document: false,
                close: Span::new(node.inner.to, node.span.to),
                apart: false,
                outer: self.context,
                pending: None,
            };
            index += 1;
            match node.kind {
                SyntaxKind::Text => {
                    if before.is_some() {
                        self.skip_option(&nodes[index - 1..end]);
                    }
                    let from = node.span.from.max(self.skip_to).min(node.span.to);
                    if blank(&self.text[from..node.span.to]) {
                        pending = before;
                    }
                    self.prose(node.span);
                }
                SyntaxKind::Space | SyntaxKind::Newline | SyntaxKind::Comment => {
                    self.end_word();
                    if node.kind != SyntaxKind::Comment {
                        self.space(node.span);
                    }
                    pending = before;
                }
                SyntaxKind::Blank => self.boundary(true),
                SyntaxKind::Escape => self.escape(node.span),
                SyntaxKind::LineBreak | SyntaxKind::Verbatim => {
                    self.end_word();
                    self.space(node.span);
                    index = node.next;
                }
                SyntaxKind::Accent => {
                    if node.span.to - node.span.from > 2 {
                        self.letters(node.span);
                    } else {
                        self.end_word();
                    }
                    index = node.next;
                }
                SyntaxKind::InlineMath | SyntaxKind::DisplayMath | SyntaxKind::MathEnvironment => {
                    self.placeholder("X", node.span);
                    index = node.next;
                }
                SyntaxKind::Command => {
                    pending = match before {
                        // A command can be an argument without braces, as in
                        // `\setlength\parindent{0pt}`.
                        Some(Pending {
                            arguments: [Read::Skip, rest @ ..],
                            placeholder,
                        }) => Some(Pending {
                            arguments: rest,
                            placeholder,
                        }),
                        _ => self.command(&nodes, index - 1, &macros),
                    };
                }
                SyntaxKind::Option => {
                    if let Some(before) = before {
                        self.skipped(before, node);
                        pending = Some(before);
                        index = node.next;
                    } else {
                        self.end_word();
                        self.emit("[", Span::new(node.span.from, node.inner.from), true);
                        open.push(frame);
                    }
                }
                SyntaxKind::Group => {
                    let argument = before.and_then(|pending| {
                        let (&first, arguments) = pending.arguments.split_first()?;
                        Some((
                            first,
                            Pending {
                                arguments,
                                ..pending
                            },
                        ))
                    });
                    if let Some((read, rest)) = argument {
                        if read == Read::Skip {
                            self.skipped(rest, node);
                            pending = Some(rest);
                            index = node.next;
                            continue;
                        }
                        frame.pending = Some(rest);
                        frame.apart = self.open_argument(read);
                    }
                    self.brace();
                    open.push(frame);
                }
                SyntaxKind::Environment => {
                    let (next, arguments) = self.environment(&node, end);
                    if let Some(next) = next {
                        index = next;
                        continue;
                    }
                    pending = arguments;
                    frame.apart = true;
                    frame.document = is_document(self.text, &node);
                    open.push(frame);
                }
                SyntaxKind::Stray => index = self.stray(&nodes, index - 1, end),
            }
        }
        self.end_word();
        (self.items, self.runs.map(Runs::finish).unwrap_or_default())
    }

    /// Starts reading an argument, returning whether its words stand apart.
    fn open_argument(&mut self, read: Read) -> bool {
        let role = match read {
            Read::Skip | Read::Prose => return false,
            // Headings in a float aren't counted, as the rest of it isn't.
            Read::Heading if self.context.role == Role::Uncounted => return true,
            Read::Heading | Read::Title => Role::Headers,
            Read::Caption => Role::Captions,
        };
        if read == Read::Title {
            self.boundary(true);
            self.context.preamble = true;
        }
        self.context.role = role;
        true
    }

    fn close(&mut self, frame: &Frame<'_>) {
        if frame.apart {
            self.end_word();
        }
        match frame.kind {
            SyntaxKind::Group => {
                self.brace();
                if self.context.preamble && !frame.outer.preamble {
                    self.boundary(true);
                }
            }
            SyntaxKind::Option => {
                self.end_word();
                self.emit("]", frame.close, true);
            }
            _ => {
                if frame.document {
                    self.items.push(Item::Document {
                        from: frame.close.from,
                        open: false,
                    });
                }
                self.boundary(frame.document);
            }
        }
        self.context = frame.outer;
    }

    /// Reads a control word, returning the arguments to expect.
    fn command<'m>(
        &mut self,
        nodes: &[SyntaxNode],
        index: usize,
        macros: &'m BTreeMap<&str, Vec<Read>>,
    ) -> Option<Pending<'m>> {
        let node = &nodes[index];
        let span = node.span;
        self.end_word();
        let mut buffer = [0; 32];
        let name = ascii(&self.text[node.name.from..node.name.to], &mut buffer)?;
        let after = node.name.to + usize::from(at(self.text, node.name.to) == 42);
        let command = Span::new(span.from, after);
        let expect = |arguments| {
            Some(Pending {
                arguments,
                placeholder: None,
            })
        };
        if let Some(arguments) = core::str::from_utf8(name)
            .ok()
            .and_then(|name| macros.get(name))
        {
            return Some(Pending {
                arguments,
                placeholder: (!arguments.contains(&Read::Prose)).then_some(span.from),
            });
        }
        if let Some(level) = section_level(name) {
            let (short, title) = arguments(nodes, index);
            let title = short.unwrap_or(title?).inner;
            let title = heading_title(self.text, title, name);
            self.items.push(Item::Section {
                from: span.from,
                line: self.document.lines.line_at(span.from),
                level,
                title: plain_title(&title),
            });
            self.boundary(true);
            return expect(&[Read::Heading]);
        }
        match name {
            b"input" | b"include" | b"subfile" => {
                let (target, end) = match arguments(nodes, index).1 {
                    Some(target) => (
                        Some(U::to_string(&self.text[target.inner.from..target.inner.to])),
                        target.span.to,
                    ),
                    None => extract_outline_include(self.text, after, name == b"input"),
                };
                let target = target.map(|target| String::from(target.trim()));
                if let Some(target) = target.filter(|target| !target.is_empty()) {
                    self.items.push(Item::Include {
                        from: span.from,
                        target,
                    });
                    self.skip_to = end;
                    self.boundary(true);
                }
                return None;
            }
            b"caption" | b"footnote" | b"footnotetext" | b"marginpar" => {
                return expect(&[Read::Caption]);
            }
            b"title" => return expect(&[Read::Title]),
            b"def" | b"gdef" | b"edef" | b"xdef" => {
                let body = nodes[index + 1..]
                    .iter()
                    .find(|node| node.kind == SyntaxKind::Group);
                self.skip_to = body.map_or(after, |body| body.span.to);
                return None;
            }
            b"par" => {
                self.boundary(true);
                return None;
            }
            b"item" => {
                self.boundary(false);
                return None;
            }
            _ => {}
        }
        if macros::is_invisible(name) {
            let arguments = macros::arguments(name, self.check);
            if arguments.is_none()
                && nodes
                    .get(index + 1)
                    .is_some_and(|next| next.span.from == after)
            {
                // Prose in an invisible argument, such as an index entry,
                // isn't part of the sentence.
                self.boundary(false);
            }
            return expect(arguments.unwrap_or_default());
        }
        if is_cite_command(name) {
            self.placeholder("[1]", command);
            return Some(Pending {
                arguments: &[Read::Skip],
                placeholder: Some(span.from),
            });
        }
        if let Some(arguments) = macros::arguments(name, self.check) {
            if macros::is_reference(name) {
                self.placeholder("1", command);
            }
            return Some(Pending {
                arguments,
                placeholder: (!arguments.contains(&Read::Prose)).then_some(span.from),
            });
        }
        if macros::is_space(name) {
            self.space(command);
        } else if let Some(text) = macros::text(name) {
            self.emit(text, command, false);
        }
        None
    }

    /// Goes past an option with a space before it, as in `\cite [p. 3]{key}`,
    /// which the tree has as text.
    fn skip_option(&mut self, nodes: &[SyntaxNode]) {
        if at(self.text, nodes[0].span.from) != 91 {
            return;
        }
        let end = nodes
            .iter()
            .take_while(|node| node.kind != SyntaxKind::Blank)
            .filter(|node| node.kind == SyntaxKind::Text)
            .find_map(|node| {
                U::find(self.text, b']', node.span.from).filter(|&end| end < node.span.to)
            });
        self.skip_to = end.map_or(self.skip_to, |end| end + 1);
    }

    /// Goes past an argument that isn't prose. A command with nothing else to
    /// show becomes a placeholder.
    fn skipped(&mut self, pending: Pending<'_>, node: SyntaxNode) {
        let Some(from) = pending.placeholder else {
            return;
        };
        let visible =
            node.kind == SyntaxKind::Group && !blank(&self.text[node.inner.from..node.inner.to]);
        if self.reads(from)
            && let Some(runs) = &mut self.runs
            && !runs.extend_placeholder(from, node.span.to)
            && visible
        {
            self.placeholder("X", Span::new(from, node.span.to));
        }
    }

    /// Reads `\begin{name}`: where to go on if its body isn't prose, or the
    /// arguments to expect.
    fn environment(
        &mut self,
        node: &SyntaxNode,
        end: usize,
    ) -> (Option<usize>, Option<Pending<'static>>) {
        self.end_word();
        let from = node.span.from;
        let mut buffer = [0; 32];
        let name = ascii(&self.text[node.name.from..node.name.to], &mut buffer).unwrap_or_default();
        let stray = node.kind == SyntaxKind::Stray;
        if environment_kind(name) != EnvironmentKind::Text
            || matches!(
                name,
                b"picture" | b"picture*" | b"tikzpicture*" | b"thebibliography"
            )
        {
            self.boundary(false);
            return (Some(if stray { end } else { node.next }), None);
        }
        if name == b"document" {
            self.items.push(Item::Document { from, open: true });
        } else if name == b"abstract" {
            self.items.push(Item::Abstract { from });
        }
        self.boundary(matches!(name, b"document" | b"abstract"));
        let skipped = macros::environment(name);
        if skipped.uncounted && !stray {
            self.context.role = Role::Uncounted;
        }
        (
            None,
            Some(Pending {
                arguments: skipped.arguments,
                placeholder: None,
            }),
        )
    }

    /// Reads a delimiter without its other half, such as one being typed.
    /// Returns where to go on.
    fn stray(&mut self, nodes: &[SyntaxNode], index: usize, end: usize) -> usize {
        let node = &nodes[index];
        let next = index + 1;
        let paragraph = || {
            let mut next = next;
            while next < end && nodes[next].kind != SyntaxKind::Blank {
                next = nodes[next].next;
            }
            next
        };
        match (
            at(self.text, node.span.from),
            at(self.text, node.span.from + 1),
        ) {
            (123, _) => self.brace(),
            (91, _) => {
                self.end_word();
                self.emit("[", node.span, true);
            }
            (36, _) | (92, 40 | 91) => {
                let next = paragraph();
                let to = nodes[next - 1].span.to.max(node.span.to);
                self.placeholder("X", Span::new(node.span.from, to));
                return next;
            }
            (92, 98) if starts(self.text, node) => {
                let mut buffer = [0; 32];
                let name = &self.text[node.name.from..node.name.to];
                if ascii(name, &mut buffer).map(environment_kind) == Some(EnvironmentKind::Math) {
                    self.boundary(false);
                    return paragraph();
                }
                return self.environment(node, end).0.unwrap_or(next);
            }
            (92, 101) => {
                let document = is_document(self.text, node);
                if document {
                    self.end_word();
                    self.items.push(Item::Document {
                        from: node.span.from,
                        open: false,
                    });
                    if self.check {
                        self.body.to = self.body.to.min(node.span.from);
                    }
                }
                self.boundary(document);
            }
            _ => self.end_word(),
        }
        next
    }

    fn escape(&mut self, span: Span) {
        self.end_word();
        let symbol = at(self.text, span.from + 1);
        match symbol {
            35..=38 | 95 | 123 | 125 => {
                let symbol = [symbol as u8];
                self.emit(core::str::from_utf8(&symbol).unwrap(), span, false);
            }
            // \, \; \: \> and a backslash before white space.
            9 | 10 | 13 | 32 | 44 | 58 | 59 | 62 => self.space(span),
            _ => {}
        }
    }

    /// Splits text into words and what's between them.
    fn prose(&mut self, span: Span) {
        let text = self.text;
        let mut index = span.from.max(self.skip_to);
        while index < span.to {
            let from = index;
            let code = at(text, index);
            index += U::char_len(text, index);
            let is_letter =
                |index: usize| index < text.len() && U::bmp_at(text, index).is_some_and(is_word);
            if is_letter(from) {
                if let Some(end) = self.plain(Span::new(from, span.to)) {
                    index = end;
                    continue;
                }
                index = U::letters_end(&text[..span.to], index).max(index);
                self.letters(Span::new(from, index));
                continue;
            }
            // These join letters into one word.
            let joins = match code {
                39 => true,
                45 | 46 => !self.check,
                _ => U::bmp_at(text, from) == Some(0x2019),
            };
            if joins && self.word.is_some() && is_letter(index) {
                continue;
            }
            self.end_word();
            if self.runs.is_none() {
                continue;
            }
            let run = |matches: fn(u32) -> bool| {
                let end = (index..span.to).find(|&index| !matches(at(text, index)));
                end.unwrap_or(span.to)
            };
            match code {
                9 | 12 | 32 | 0xa0 => {
                    index = run(|code| matches!(code, 9 | 12 | 32 | 0xa0));
                    self.space(Span::new(from, index));
                }
                126 => self.space(Span::new(from, index)),
                38 => self.boundary(false),
                35 | 94 | 95 => {}
                45 => {
                    index = run(|code| code == 45);
                    let span = Span::new(from, index);
                    match index - from {
                        2 => self.emit("–", span, false),
                        3 => self.emit("—", span, false),
                        _ => self.emit(&U::to_string(&text[from..index]), span, true),
                    }
                }
                _ => {
                    let span = Span::new(from, index);
                    self.emit(&U::to_string(&text[from..index]), span, true);
                }
            }
        }
    }

    /// Adds the words up to the last space of the plain text that `span`
    /// starts with, if it has more than one, and returns where they end. Read
    /// one at a time, these words and what's between them would be segments
    /// that join into the same one.
    fn plain(&mut self, span: Span) -> Option<usize> {
        if self.word.is_some()
            || !(self.context.preamble || (self.body.from <= span.from && span.to <= self.body.to))
        {
            return None;
        }
        let runs = self.runs.as_mut()?;
        let text = self.text;
        let mut end = span.from;
        let mut index = span.from;
        while index < span.to {
            let character = at(text, index);
            let next = at(text, index + 1);
            match character {
                // More than one space becomes one, and dashes are replaced.
                32 if next != 32 => end = index,
                45 if next != 45 => {}
                0..=127 if PLAIN[character as usize] => {}
                _ => break,
            }
            index += 1;
        }
        if end == span.from {
            return None;
        }
        let plain = Span::new(span.from, end);
        runs.plain(&text[plain.from..plain.to], plain, self.context);
        Some(end)
    }

    /// A brace is part of the word around it, but splits it in check mode.
    fn brace(&mut self) {
        if self.check {
            self.end_word();
        }
    }

    fn letters(&mut self, span: Span) {
        match &mut self.word {
            Some((word, _)) => word.to = span.to,
            None => self.word = Some((span, self.context)),
        }
    }

    fn end_word(&mut self) {
        let Some((span, context)) = self.word.take() else {
            return;
        };
        if self.check && !context.preamble && (span.from < self.body.from || span.to > self.body.to)
        {
            return;
        }
        if !self.word_text {
            self.items.push(Item::Word {
                span,
                text: String::new(),
                role: context.role,
                preamble: context.preamble,
            });
            return;
        }
        let source = &self.text[span.from..span.to];
        let exact = !U::contains(source, b'\\') && !U::contains(source, b'{');
        let exact = exact && !U::contains(source, b'}');
        let text = if exact {
            U::to_string(source)
        } else {
            decode(source)
        };
        if let Some(runs) = &mut self.runs {
            runs.word(&text, units::<U>(&text), span, exact, context);
            return;
        }
        self.items.push(Item::Word {
            span,
            text,
            role: context.role,
            preamble: context.preamble,
        });
    }

    /// Whether what's at `from` is read at all.
    fn reads(&self, from: usize) -> bool {
        !self.check || self.context.preamble || (self.body.from..self.body.to).contains(&from)
    }

    fn space(&mut self, span: Span) {
        let exact = span.to - span.from == 1 && at(self.text, span.from) == 32;
        if self.reads(span.from)
            && let Some(runs) = &mut self.runs
        {
            runs.space(span, exact);
        }
    }

    fn emit(&mut self, text: &str, span: Span, exact: bool) {
        if self.reads(span.from)
            && let Some(runs) = &mut self.runs
        {
            runs.emit(text, units::<U>(text), span, exact, self.context);
        }
    }

    fn placeholder(&mut self, text: &str, span: Span) {
        self.end_word();
        if self.reads(span.from)
            && let Some(runs) = &mut self.runs
        {
            runs.placeholder(text, span, self.context);
        }
    }

    fn boundary(&mut self, paragraph: bool) {
        self.end_word();
        if let Some(runs) = &mut self.runs {
            runs.boundary(paragraph);
        }
    }
}

/// ASCII that is its own text wherever it is: letters, digits and the
/// punctuation that `prose` has no case for.
const PLAIN: [bool; 128] = {
    let mut table = [false; 128];
    let marks = b"!\"'()*+,./:;<=>?@`|";
    let mut index = 0;
    while index < table.len() {
        table[index] = (index as u8).is_ascii_alphanumeric();
        index += 1;
    }
    index = 0;
    while index < marks.len() {
        table[marks[index] as usize] = true;
        index += 1;
    }
    table
};

/// A command's first option and group, which spaces can come before.
fn arguments(nodes: &[SyntaxNode], command: usize) -> (Option<SyntaxNode>, Option<SyntaxNode>) {
    let mut option = None;
    let mut index = command + 1;
    while let Some(&node) = nodes.get(index) {
        match node.kind {
            SyntaxKind::Group => return (option, Some(node)),
            SyntaxKind::Option => option = option.or(Some(node)),
            SyntaxKind::Space | SyntaxKind::Newline | SyntaxKind::Comment => {}
            _ => break,
        }
        index = node.next;
    }
    (option, None)
}

/// Whether the node starts with `\begin`.
fn starts<U: Unit>(text: &[U], node: &SyntaxNode) -> bool {
    matches!(node.kind, SyntaxKind::Environment | SyntaxKind::Stray)
        && crate::text::starts_with(text, node.span.from, b"\\begin")
}

fn blank<U: Unit>(text: &[U]) -> bool {
    text.iter().all(|unit| is_js_space(unit.code()))
}

fn is_document<U: Unit>(text: &[U], node: &SyntaxNode) -> bool {
    ascii(&text[node.name.from..node.name.to], &mut [0; 32]) == Some(b"document")
}

/// How many of the document's units `text` takes.
fn units<U: Unit>(text: &str) -> usize {
    if U::UTF16 && !text.is_ascii() {
        text.encode_utf16().count()
    } else {
        text.len()
    }
}

fn plain_title(title: &str) -> String {
    let title = title.replace('$', "");
    title.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Turns a word's source into the text it typesets: accent commands become
/// Unicode and braces are dropped.
fn decode<U: Unit>(source: &[U]) -> String {
    let source = U::to_string(source);
    let mut text = String::with_capacity(source.len());
    let mut rest = source.as_str();
    while let Some(character) = rest.chars().next() {
        if character == '\\'
            && let Some((accented, after)) = accent(&rest[1..])
        {
            text.push_str(&accented);
            rest = after;
            continue;
        }
        if !matches!(character, '{' | '}') {
            text.push(character);
        }
        rest = &rest[character.len_utf8()..];
    }
    text
}

/// Reads an accent and its letter after the backslash: `'e`, `"{o}` or
/// `"{\i}`.
fn accent(source: &str) -> Option<(String, &str)> {
    let mark = match source.chars().next()? {
        '\'' => '\u{301}',
        '`' => '\u{300}',
        '^' => '\u{302}',
        '"' => '\u{308}',
        '~' => '\u{303}',
        '=' => '\u{304}',
        '.' => '\u{307}',
        _ => return None,
    };
    let rest = &source[1..];
    let (letter, after) = match rest.strip_prefix('{') {
        Some(group) => {
            let group = group.trim_start();
            let dotless = group.strip_prefix('\\');
            let letter = dotless.unwrap_or(group).chars().next()?;
            if dotless.is_some() && !matches!(letter, 'i' | 'j') {
                return None;
            }
            let after = &dotless.unwrap_or(group)[letter.len_utf8()..];
            (letter, after.trim_start().strip_prefix('}')?)
        }
        None => {
            let letter = rest.chars().next()?;
            (letter, &rest[letter.len_utf8()..])
        }
    };
    if !is_word(letter.into()) {
        return None;
    }
    let accented = match compose(letter, mark) {
        Some(composed) => composed.to_string(),
        None => String::from_iter([letter, mark]),
    };
    Some((accented, after))
}
