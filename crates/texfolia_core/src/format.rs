//! Prototype formatter (NAT-585). Conservative indentation and whitespace
//! formatting driven by the scanner's event stream, so an editor that already
//! holds a parsed [`Document`] formats without parsing again.
//!
//! The rules follow upstream tex-fmt v0.5.7 (MIT License, Copyright (c)
//! William George Underwood; see `tests/format/upstream/LICENSE`) so its
//! output is a usable baseline. No tex-fmt code is copied: this is written
//! from scratch on the scanner's events. Formatting scope matches tex-fmt
//! with `wrap = false` and `format-tables = false`:
//!
//! - re-indent lines by environments (list environments by two levels, with
//!   `\item` lines one level back) and by `{` `(` `[` brackets, including
//!   escaped braces as tex-fmt does (so an unmatched `\left\{` stays open);
//! - move `\begin`, `\end`, `\item` and sectioning commands onto their own
//!   line, but only where the line break can't add a space token: where
//!   whitespace already separates them from the text before, in math mode,
//!   after a control word, or around commands that end the paragraph;
//! - expand tabs between tokens, remove trailing whitespace, collapse runs of
//!   blank lines to one, and end the file with exactly one line break.
//!
//! It never touches verbatim environments, `\verb`-style arguments, lines
//! marked with `% tex-fmt: skip`, or blocks between `% tex-fmt: off` and
//! `% tex-fmt: on`. Every edit replaces only spaces, tabs and line breaks.
//! Nothing in a release build calls this module; see
//! `scripts/fmt-prototype/README.md` for the results.

use alloc::{string::String, vec::Vec};
use core::{iter::Peekable, mem};

use crate::{
    Delimiter, Document, EnvironmentKind, Event, EventKind, Mode, Span, Unit,
    diagnostics::LineIndex, text::at,
};

/// The tex-fmt settings the prototype supports. Lists add to the defaults,
/// as `texfolia.toml` does for tex-fmt.
#[derive(Clone, Debug)]
pub struct FormatOptions {
    pub tabsize: u8,
    /// Indent with tabs instead of spaces.
    pub tabs: bool,
    pub lists: Vec<String>,
    pub verbatims: Vec<String>,
    pub no_indent_envs: Vec<String>,
}

impl Default for FormatOptions {
    fn default() -> Self {
        let names = |list: &[&str]| list.iter().map(|name| String::from(*name)).collect();
        Self {
            tabsize: 2,
            tabs: false,
            lists: names(&[
                "itemize",
                "enumerate",
                "description",
                "inlineroman",
                "inventory",
            ]),
            verbatims: names(&["verbatim", "Verbatim", "lstlisting", "minted", "comment"]),
            no_indent_envs: names(&["document"]),
        }
    }
}

/// Replace `span` with `text` (spaces, tabs and line breaks only).
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FormatEdit {
    pub span: Span,
    pub text: String,
}

/// The prototype needs the event stream: build the document with
/// [`Document::new`], not [`Document::for_lint`].
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct NoEvents;

/// Format UTF-8 `text` (the CLI's cold path: parse, format, apply).
pub fn format(text: &str, options: &FormatOptions) -> String {
    let document = Document::new(text.as_bytes().to_vec());
    let edits = document
        .format_edits(options)
        .expect("Document::new keeps events");
    apply_edits(text, &edits)
}

/// Apply sorted, non-overlapping edits to UTF-8 `text`.
pub fn apply_edits(text: &str, edits: &[FormatEdit]) -> String {
    let mut output = String::with_capacity(text.len() + text.len() / 8);
    let mut from = 0;
    for edit in edits {
        output.push_str(&text[from..edit.span.from]);
        output.push_str(&edit.text);
        from = edit.span.to;
    }
    output.push_str(&text[from..]);
    output
}

impl<U: Unit> Document<U> {
    /// The whitespace edits that format this document, in order.
    pub fn format_edits(&self, options: &FormatOptions) -> Result<Vec<FormatEdit>, NoEvents> {
        if !self.keeps_events() {
            return Err(NoEvents);
        }
        Ok(Formatter::new(self.text(), self.line_index(), self.events(), options).run())
    }

    /// The zero-based line and UTF-16 column of `offset`, as LSP positions use.
    pub fn line_character(&self, offset: usize) -> (u32, u32) {
        let (line, column) = self.line_index().position(self.text(), offset);
        ((line - 1) as u32, (column - 1) as u32)
    }
}

/// Environments that end the paragraph before they start and end, so TeX
/// drops a space before `\begin` or `\end` (lists are added from the options).
const PARAGRAPH_ENVIRONMENTS: [&[u8]; 24] = [
    b"center",
    b"flushleft",
    b"flushright",
    b"quote",
    b"quotation",
    b"verse",
    b"trivlist",
    b"list",
    b"equation",
    b"equation*",
    b"align",
    b"align*",
    b"gather",
    b"gather*",
    b"multline",
    b"multline*",
    b"flalign",
    b"flalign*",
    b"alignat",
    b"alignat*",
    b"eqnarray",
    b"eqnarray*",
    b"displaymath",
    b"thebibliography",
];

const SECTIONS: [&[u8]; 5] = [
    b"section",
    b"subsection",
    b"subsubsection",
    b"chapter",
    b"part",
];

struct Formatter<'a, U, I: Iterator<Item = Event>> {
    text: &'a [U],
    lines: &'a LineIndex,
    events: Peekable<I>,
    /// The current line's non-empty events before its line break, reused.
    content: Vec<Event>,
    options: &'a FormatOptions,
    edits: Vec<FormatEdit>,
    /// tex-fmt's "actual" indent: may go negative and stays that way.
    indent: i32,
    /// The verbatim environment being skipped, by name.
    verbatim: Option<Span>,
    /// Inside `% tex-fmt: off`.
    ignore: bool,
    previous_blank: bool,
}

/// What one line (or one piece of a split line) contributes to indentation.
#[derive(Default)]
struct Piece {
    environment: i32,
    /// The most environment levels closed at any point: `\end` lines
    /// de-indent themselves.
    ends: i32,
    no_indent_end: bool,
    item: bool,
    brackets: i32,
    /// The most brackets closed at any point: tex-fmt's "back".
    closed: i32,
}

impl<'a, U: Unit, I: Iterator<Item = Event>> Formatter<'a, U, I> {
    fn new(text: &'a [U], lines: &'a LineIndex, events: I, options: &'a FormatOptions) -> Self {
        Self {
            text,
            lines,
            events: events.peekable(),
            content: Vec::new(),
            options,
            edits: Vec::new(),
            indent: 0,
            verbatim: None,
            ignore: false,
            previous_blank: false,
        }
    }

    fn run(mut self) -> Vec<FormatEdit> {
        let text = self.text;
        // The last unit that isn't whitespace: everything after it goes.
        let Some(last) = text
            .iter()
            .rposition(|unit| !matches!(unit.code(), 32 | 9 | 10 | 13))
        else {
            if !text.is_empty() {
                self.edit(Span::new(0, text.len()), "\n");
            }
            return self.edits;
        };
        let line_count = self.lines.lines();
        let last_line = self.lines.position(text, last).0;
        for line in 1..=last_line {
            let start = self.lines.start(line);
            let end = self.lines.end(text, line);
            let after = if line < line_count {
                self.lines.start(line + 1)
            } else {
                text.len()
            };
            // Verbatim line breaks and math closed at a blank line are
            // empty or start after `end`; nothing below needs them.
            let mut content = mem::take(&mut self.content);
            content.clear();
            while let Some(event) = self.events.next_if(|event| event.span.from < after) {
                if event.span.from < end && event.span.from < event.span.to {
                    content.push(event);
                }
            }
            self.line(&content, start, end, after);
            self.content = content;
        }
        // Exactly one line break after the last line.
        let end = self.lines.end(text, last_line);
        let after = if last_line < line_count {
            self.lines.start(last_line + 1)
        } else {
            text.len()
        };
        if after == end {
            self.edit(Span::new(end, end), "\n");
        } else if after < text.len() {
            self.edit(Span::new(after, text.len()), "");
        }
        self.edits
    }

    fn edit(&mut self, span: Span, text: &str) {
        self.edits.push(FormatEdit {
            span,
            text: String::from(text),
        });
    }

    fn line(&mut self, content: &[Event], start: usize, end: usize, after: usize) {
        // Skipped lines keep every unit, including trailing whitespace.
        if self.skip(content) {
            self.previous_blank = false;
            return;
        }
        if content.is_empty() {
            if self.previous_blank {
                self.edit(Span::new(start, after), "");
            } else if end > start {
                self.edit(Span::new(start, end), "");
            }
            self.previous_blank = true;
            return;
        }
        self.previous_blank = false;
        let line_break = if end + 2 == after { "\r\n" } else { "\n" };
        let mut piece = Piece::default();
        let mut leading = Span::new(start, content[0].span.from);
        let mut prefix = "";
        let mark = self.edits.len();
        for (index, &event) in content.iter().enumerate() {
            if index > 0 {
                let gap = Span::new(content[index - 1].span.to.min(end), event.span.from);
                if self.splits(content[index - 1], event) {
                    self.indent_piece(leading, prefix, &piece);
                    piece = Piece::default();
                    leading = gap;
                    prefix = line_break;
                } else {
                    self.expand_tabs(gap);
                }
            }
            self.count(&mut piece, event);
        }
        self.indent_piece(leading, prefix, &piece);
        // Trailing whitespace, except inside a `\verb` that runs to the end.
        let tail = content[content.len() - 1];
        let mut last = tail.span.to.min(end);
        if tail.kind == EventKind::Comment {
            while last > tail.span.from && matches!(at(self.text, last - 1), 32 | 9) {
                last -= 1;
            }
        }
        if last < end && !(tail.kind == EventKind::Verbatim && tail.span.to >= end) {
            self.edit(Span::new(last, end), "");
        }
        // Tab expansion and split pieces are recorded out of order.
        self.edits[mark..].sort_unstable_by_key(|edit| edit.span.from);
    }

    /// Replace tabs between tokens with spaces, as tex-fmt does everywhere
    /// (comments and verbatim text keep theirs).
    fn expand_tabs(&mut self, gap: Span) {
        let units = &self.text[gap.from..gap.to];
        if self.options.tabs || !units.iter().any(|unit| unit.code() == 9) {
            return;
        }
        let mut replacement = String::new();
        for unit in units {
            if unit.code() == 9 {
                for _ in 0..self.options.tabsize {
                    replacement.push(' ');
                }
            } else {
                replacement.push(' ');
            }
        }
        self.edit(gap, &replacement);
    }

    /// Whether the line is skipped: inside a verbatim environment or a
    /// `% tex-fmt: off` block, or marked to skip. Updates both states.
    fn skip(&mut self, events: &[Event]) -> bool {
        let mut preserve = self.verbatim.is_some() || self.ignore;
        if let Some(comment) = events
            .iter()
            .rev()
            .find(|event| event.kind == EventKind::Comment)
        {
            let mut to = comment.span.to;
            while to > comment.span.from && matches!(at(self.text, to - 1), 32 | 9 | 10 | 13) {
                to -= 1;
            }
            let comment = &self.text[comment.span.from..to];
            if ends_with(comment, b"% tex-fmt: skip") {
                preserve = true;
            } else if ends_with(comment, b"% tex-fmt: off") {
                preserve = true;
                self.ignore = true;
            } else if ends_with(comment, b"% tex-fmt: on") {
                preserve = true;
                self.ignore = false;
            }
        }
        for event in events {
            match (event.kind, self.verbatim) {
                (EventKind::EnvironmentStart(kind), None) => {
                    let name = environment_name(self.text, event.span);
                    if kind == EnvironmentKind::Verbatim
                        || self.options.verbatims.iter().any(|v| self.is(name, v))
                    {
                        self.verbatim = Some(name);
                        preserve = true;
                    }
                }
                (EventKind::EnvironmentEnd, Some(open)) => {
                    let name = environment_name(self.text, event.span);
                    if self.text[name.from..name.to] == self.text[open.from..open.to] {
                        self.verbatim = None;
                    }
                }
                _ => {}
            }
        }
        preserve
    }

    /// Whether `event` moves onto a new line after `previous`. tex-fmt splits
    /// before every `\begin`, `\end`, `\item` and sectioning command; a line
    /// break there adds a space token unless whitespace was already there,
    /// the space falls in math mode or after a control word, or the command
    /// ends the paragraph first (TeX then drops the space).
    fn splits(&self, previous: Event, event: Event) -> bool {
        let text = self.text;
        let drops_space = match event.kind {
            EventKind::EnvironmentStart(_) | EventKind::EnvironmentEnd => {
                self.paragraph_environment(environment_name(text, event.span))
            }
            EventKind::Command => {
                let name = command_name(text, event.span);
                let splits = self.is_ascii(name, b"item")
                    || (at(text, event.span.to) == 123
                        && SECTIONS.iter().any(|section| self.is_ascii(name, section)));
                if !splits {
                    return false;
                }
                true
            }
            _ => return false,
        };
        let math = previous.mode == Mode::Math
            && !matches!(
                previous.kind,
                EventKind::MathEnd(_) | EventKind::EnvironmentEnd
            );
        let control_word = previous.kind == EventKind::Command
            && matches!(at(text, previous.span.to - 1), 65..=90 | 97..=122);
        // LaTeX ignores spaces after `\begin{center}`, and after
        // `\end{center}` it is back in vertical mode.
        let after_paragraph = matches!(
            previous.kind,
            EventKind::EnvironmentStart(_) | EventKind::EnvironmentEnd
        ) && self
            .paragraph_environment(environment_name(text, previous.span));
        previous.span.to < event.span.from || drops_space || math || control_word || after_paragraph
    }

    fn paragraph_environment(&self, name: Span) -> bool {
        PARAGRAPH_ENVIRONMENTS
            .iter()
            .any(|env| self.is_ascii(name, env))
            || self.options.lists.iter().any(|list| self.is(name, list))
    }

    fn count(&self, piece: &mut Piece, event: Event) {
        let text = self.text;
        let mut bracket = |delta: i32| {
            piece.brackets += delta;
            piece.closed = piece.closed.max(-piece.brackets);
        };
        match event.kind {
            EventKind::GroupStart { .. } => bracket(1),
            EventKind::GroupEnd { .. } => bracket(-1),
            EventKind::MathStart(Delimiter::Parenthesis | Delimiter::Bracket) => bracket(1),
            EventKind::MathEnd(Delimiter::Parenthesis | Delimiter::Bracket) => bracket(-1),
            // As tex-fmt: `\{ … \}` sets indent; an unmatched `\left\{` stays open.
            EventKind::Escape => match at(text, event.span.from + 1) {
                123 => bracket(1),
                125 => bracket(-1),
                _ => {}
            },
            EventKind::Punctuation => {
                for unit in &text[event.span.from..event.span.to] {
                    match unit.code() {
                        40 | 91 | 123 => bracket(1),
                        41 | 93 | 125 => bracket(-1),
                        _ => {}
                    }
                }
            }
            EventKind::EnvironmentStart(_) | EventKind::EnvironmentEnd => {
                let name = environment_name(text, event.span);
                let begin = matches!(event.kind, EventKind::EnvironmentStart(_));
                if self.options.no_indent_envs.iter().any(|n| self.is(name, n)) {
                    piece.no_indent_end |= !begin;
                    return;
                }
                let levels = 1 + i32::from(self.options.lists.iter().any(|l| self.is(name, l)));
                if begin {
                    piece.environment += levels;
                } else {
                    piece.environment -= levels;
                    piece.ends = piece.ends.max(-piece.environment);
                }
            }
            EventKind::Command => {
                piece.item |= self.is_ascii(command_name(text, event.span), b"item");
            }
            _ => {}
        }
    }

    /// Indent one line (or piece) and record its effect on the next.
    fn indent_piece(&mut self, leading: Span, prefix: &str, piece: &Piece) {
        let back = if self.indent == 0 {
            0
        } else if piece.ends > 0 {
            piece.ends
        } else if piece.no_indent_end {
            0
        } else {
            i32::from(piece.item)
        };
        let visual = (self.indent - back - piece.closed).max(0);
        self.indent += piece.environment + piece.brackets;
        let width = visual as usize * usize::from(self.options.tabsize);
        let character = if self.options.tabs { 9 } else { 32 };
        let current = &self.text[leading.from..leading.to];
        if prefix.is_empty()
            && current.len() == width
            && current.iter().all(|unit| unit.code() == character)
        {
            return;
        }
        let mut replacement = String::with_capacity(prefix.len() + width);
        replacement.push_str(prefix);
        for _ in 0..width {
            replacement.push(if self.options.tabs { '\t' } else { ' ' });
        }
        self.edits.push(FormatEdit {
            span: leading,
            text: replacement,
        });
    }

    fn is(&self, span: Span, name: &str) -> bool {
        self.is_ascii(span, name.as_bytes())
    }

    fn is_ascii(&self, span: Span, name: &[u8]) -> bool {
        span.to - span.from == name.len()
            && self.text[span.from..span.to]
                .iter()
                .zip(name)
                .all(|(unit, &byte)| unit.code() == u32::from(byte))
    }
}

/// The name in `\begin{name}` or `\end{name}`, trimmed.
fn environment_name<U: Unit>(text: &[U], span: Span) -> Span {
    let open = text[span.from..span.to]
        .iter()
        .position(|unit| unit.code() == 123)
        .map_or(span.to, |p| span.from + p + 1);
    let mut name = Span::new(open, span.to.saturating_sub(1).max(open));
    while name.from < name.to && matches!(at(text, name.from), 32 | 9) {
        name.from += 1;
    }
    while name.to > name.from && matches!(at(text, name.to - 1), 32 | 9) {
        name.to -= 1;
    }
    name
}

/// The name of `\name` or `\name*`.
fn command_name<U: Unit>(text: &[U], span: Span) -> Span {
    let to = if at(text, span.to - 1) == 42 {
        span.to - 1
    } else {
        span.to
    };
    Span::new(span.from + 1, to)
}

fn ends_with<U: Unit>(text: &[U], suffix: &[u8]) -> bool {
    text.len() >= suffix.len()
        && text[text.len() - suffix.len()..]
            .iter()
            .zip(suffix)
            .all(|(unit, &byte)| unit.code() == u32::from(byte))
}
