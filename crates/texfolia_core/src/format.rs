//! The LaTeX formatter: indentation, line wrapping, table alignment and
//! whitespace, in one pass over UTF-8 text.
//!
//! It covers every formatting option of tex-fmt v0.5.7 (MIT License,
//! Copyright (c) William George Underwood), under the same names in
//! `texfolia.toml`, and follows its rules so tex-fmt's output is the
//! baseline. No tex-fmt code is copied. Where the two differ, this formatter
//! keeps the rendered document unchanged:
//!
//! - It moves `\begin`, `\end`, `\item` and sectioning commands onto their
//!   own line only where the line break can't add a space: where whitespace
//!   already separates them from the text before, in math mode, after a
//!   control word, or around commands that end the paragraph.
//! - It wraps lines only at the configured wrap characters and puts `% ` at
//!   the start of a wrapped comment line.
//! - It leaves verbatim environments, `\verb`-style arguments, comments'
//!   tabs, lines marked `% tex-fmt: skip` and blocks between
//!   `% tex-fmt: off` and `% tex-fmt: on` exactly as written.
//! - Its output is idempotent: formatting it again changes nothing.
//!
//! [`format_edits`] returns the edits that format a text instead of the whole
//! output, so an editor applies them without diffing.

use alloc::{string::String, vec::Vec};
use core::ops::Range;

use crate::scanner::{EnvironmentKind, environment_kind, text_in_math};

/// The formatting options of `texfolia.toml`'s `[fmt]` table, with
/// tex-fmt's defaults. `lists`, `verbatims` and `no_indent_envs` hold the
/// complete lists, defaults included.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FormatOptions {
    /// Wrap long lines.
    pub wrap: bool,
    /// The longest line, in characters, before it is wrapped.
    pub wraplen: u32,
    /// The shortest line wrapping aims for. `None`: `wraplen - 10`, or
    /// `wraplen` when that is under 50. Capped at `wraplen`.
    pub wrapmin: Option<u32>,
    /// Indentation characters per level.
    pub tabsize: u8,
    /// Indent with tabs instead of spaces (`tabchar = "tab"`).
    pub tabs: bool,
    /// Align the columns of `tabular` environments.
    pub format_tables: bool,
    /// Environments indented like `itemize`: two levels, `\item` lines one back.
    pub lists: Vec<String>,
    /// Environments left exactly as written, in addition to the ones the
    /// parser already knows (`verbatim*`, `BVerbatim`, `alltt`, ...).
    pub verbatims: Vec<String>,
    /// Environments whose bodies aren't indented.
    pub no_indent_envs: Vec<String>,
    /// Characters after which a line may be wrapped.
    pub wrap_chars: Vec<char>,
}

/// tex-fmt's default list environments.
pub const DEFAULT_LISTS: [&str; 5] = [
    "itemize",
    "enumerate",
    "description",
    "inlineroman",
    "inventory",
];
/// tex-fmt's default verbatim environments.
pub const DEFAULT_VERBATIMS: [&str; 5] =
    ["verbatim", "Verbatim", "lstlisting", "minted", "comment"];
/// tex-fmt's default environments whose bodies aren't indented.
pub const DEFAULT_NO_INDENT_ENVS: [&str; 1] = ["document"];

impl Default for FormatOptions {
    fn default() -> Self {
        let names = |list: &[&str]| list.iter().map(|name| String::from(*name)).collect();
        Self {
            wrap: true,
            wraplen: 80,
            wrapmin: None,
            tabsize: 2,
            tabs: false,
            format_tables: false,
            lists: names(&DEFAULT_LISTS),
            verbatims: names(&DEFAULT_VERBATIMS),
            no_indent_envs: names(&DEFAULT_NO_INDENT_ENVS),
            wrap_chars: alloc::vec![' '],
        }
    }
}

impl FormatOptions {
    /// The options a `texfolia.toml` `[fmt]` table sets. Lists add to the
    /// defaults; a non-empty `wrap-chars` replaces them.
    #[cfg(feature = "config")]
    pub fn from_config(config: &crate::config::FmtConfig) -> Self {
        let mut options = Self::default();
        if let Some(wrap) = config.wrap {
            options.wrap = wrap;
        }
        if let Some(wraplen) = config.wraplen {
            options.wraplen = wraplen;
        }
        options.wrapmin = config.wrapmin;
        if let Some(tabsize) = config.tabsize {
            options.tabsize = tabsize;
        }
        options.tabs = config.tabchar == Some(crate::config::TabChar::Tab);
        if let Some(tables) = config.format_tables {
            options.format_tables = tables;
        }
        for (list, extra) in [
            (&mut options.lists, &config.lists),
            (&mut options.verbatims, &config.verbatims),
            (&mut options.no_indent_envs, &config.no_indent_envs),
        ] {
            if let Some(extra) = extra {
                list.extend(extra.iter().cloned());
            }
        }
        if let Some(chars) = &config.wrap_chars
            && !chars.is_empty()
        {
            options.wrap_chars = chars.clone();
        }
        options
    }

    fn resolved_wrapmin(&self) -> usize {
        let wraplen = self.wraplen as usize;
        match self.wrapmin {
            Some(min) => (min as usize).min(wraplen),
            None if wraplen >= 50 => wraplen - 10,
            None => wraplen,
        }
    }
}

/// Replace `from..to` (byte offsets into the formatted text) with
/// [`Formatted::text`] of this edit.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FormatEdit {
    pub from: usize,
    pub to: usize,
    text: Range<u32>,
}

/// Something the formatter couldn't do well, such as a line it couldn't
/// wrap. `line` is one-based, in the input.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FormatWarning {
    pub line: usize,
    pub message: &'static str,
}

/// The result of [`format_edits`]: sorted, disjoint edits and warnings.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Formatted {
    pub edits: Vec<FormatEdit>,
    pub warnings: Vec<FormatWarning>,
    inserted: String,
}

impl Formatted {
    /// The replacement text of `edit`.
    pub fn text(&self, edit: &FormatEdit) -> &str {
        &self.inserted[edit.text.start as usize..edit.text.end as usize]
    }

    /// Apply the edits to `source`, the text they were made for.
    pub fn apply(&self, source: &str) -> String {
        if self.edits.is_empty() {
            return String::from(source);
        }
        let mut output = String::with_capacity(source.len() + self.inserted.len());
        let mut from = 0;
        for edit in &self.edits {
            output.push_str(&source[from..edit.from]);
            output.push_str(self.text(edit));
            from = edit.to;
        }
        output.push_str(&source[from..]);
        output
    }
}

/// Format `text`.
pub fn format(text: &str, options: &FormatOptions) -> String {
    format_edits(text, options).apply(text)
}

/// The edits that format `text`, in order.
pub fn format_edits(text: &str, options: &FormatOptions) -> Formatted {
    Formatter::new(text.as_bytes(), options).run()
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

/// The commands the lexer treats specially.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Command {
    Begin,
    End,
    /// `\verb` and friends: the argument is verbatim.
    Verbatim,
    Item,
    /// Sectioning, which tex-fmt starts on a new line.
    Section,
    Other,
}

#[inline]
fn classify(name: &[u8]) -> Command {
    match name {
        b"begin" => Command::Begin,
        b"end" => Command::End,
        b"verb" | b"Verb" | b"lstinline" | b"mintinline" => Command::Verbatim,
        b"item" => Command::Item,
        b"section" | b"subsection" | b"subsubsection" | b"chapter" | b"part" => Command::Section,
        _ => Command::Other,
    }
}

const SKIP: &[u8] = b"% tex-fmt: skip";
const OFF: &[u8] = b"% tex-fmt: off";
const ON: &[u8] = b"% tex-fmt: on";

/// Bytes the lexer stops at; everything else (spaces included) is skipped in
/// runs.
const SPECIAL: [bool; 256] = {
    let mut table = [false; 256];
    let bytes = b"\\{}()[]%$&\t";
    let mut i = 0;
    while i < bytes.len() {
        table[bytes[i] as usize] = true;
        i += 1;
    }
    table
};

#[inline]
fn ordinary_len(text: &[u8]) -> usize {
    let mut remaining = text;
    while let Some((chunk, rest)) = remaining.split_first_chunk::<8>() {
        let word = u64::from_le_bytes(*chunk);
        // Clearing bit 0x20 puts every special byte in 4..=9 or '['..=']'.
        // Clear bit 0x80 as well so the additions set each lane's high bit
        // at the given threshold without carrying into the next byte.
        let folded = word & u64::from_le_bytes([0x5f; 8]);
        let low = (folded + u64::from_le_bytes([0x80 - 4; 8]))
            & !(folded + u64::from_le_bytes([0x80 - 10; 8]));
        let high = folded + u64::from_le_bytes([0x80 - b'['; 8]);
        let mut candidates = (low | high) & !word & u64::from_le_bytes([0x80; 8]);
        while candidates != 0 {
            let index = (candidates.trailing_zeros() / 8) as usize;
            if SPECIAL[chunk[index] as usize] {
                return text.len() - remaining.len() + index;
            }
            candidates &= candidates - 1;
        }
        remaining = rest;
    }
    let tail = remaining
        .iter()
        .position(|&byte| SPECIAL[byte as usize])
        .unwrap_or(remaining.len());
    text.len() - remaining.len() + tail
}

#[cfg(test)]
#[test]
fn ordinary_run_stops_at_first_special_byte() {
    for fill in [b'a', b'~', 0xa4] {
        let mut text = [fill; 19];
        text[18] = b'}';
        for index in 0..18 {
            for byte in u8::MIN..=u8::MAX {
                text[index] = byte;
                let special = SPECIAL[byte as usize];
                assert_eq!(ordinary_len(&text), if special { index } else { 18 });
                assert_eq!(
                    ordinary_len(&text[..=index]),
                    if special { index } else { index + 1 },
                );
            }
            text[index] = fill;
        }
    }
}

/// Frames deeper than this aren't tracked (they only decide math mode).
const MAX_FRAMES: usize = 256;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum FrameKind {
    Group,
    Dollar,
    DoubleDollar,
    Parenthesis,
    Bracket,
    Environment { from: u32, to: u32 },
}

#[derive(Clone, Copy, Debug)]
struct Frame {
    kind: FrameKind,
    math: bool,
}

/// The token just before the lexer's position, when no whitespace separates
/// them: whether a line break there would add a space.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Previous {
    None,
    Other { math: bool },
    ControlWord,
    Environment { paragraph: bool, math: bool },
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Kind {
    Open,
    Close,
    Begin {
        levels: i8,
        no_indent: bool,
    },
    End {
        levels: i8,
        no_indent: bool,
    },
    Item,
    /// The line splits before this position.
    Split,
    /// The rest of the line is a comment.
    Comment,
    Verbatim,
    /// A column separator of the table being aligned.
    Ampersand,
    Tab,
    TableBegin,
    TableEnd,
}

#[derive(Clone, Copy, Debug)]
struct Token {
    from: u32,
    to: u32,
    kind: Kind,
}

/// What one output line contributes to indentation.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Counts {
    environment: i32,
    /// The most environment levels closed at any point: `\end` lines
    /// de-indent themselves.
    ends: i32,
    no_indent_end: bool,
    item: bool,
    brackets: i32,
    /// The most brackets closed at any point.
    closed: i32,
    table_begin: bool,
    table_end: bool,
}

/// The counts of each rest of a wrapped line that ends at `to`: `counts[i]`
/// starts at token `first + i`.
struct Rests {
    to: usize,
    first: usize,
    counts: Vec<Counts>,
}

/// One output line still to indent: content `from..to`, replacing `leading`.
#[derive(Clone, Copy, Debug)]
struct Piece {
    leading: (usize, usize),
    /// Starts a new line: the edit adds a line break first.
    newline: bool,
    /// A wrapped comment's continuation: the edit adds `% `.
    comment: bool,
    from: usize,
    to: usize,
}

/// A line of the table being aligned, whose edits wait for the table's end.
#[derive(Clone, Debug)]
struct TableLine {
    leading: (usize, usize),
    newline: bool,
    indent: usize,
    /// Its gaps in `Table::gaps`.
    gaps: Range<usize>,
    /// Its column separators in `Table::ampersands`.
    ampersands: Range<usize>,
}

/// Where the padding before a column separator goes.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Before {
    /// After the indentation: the separator starts the line.
    Leading,
    /// Into this gap of `Table::gaps`.
    Gap(usize),
    /// Inserted at this offset: no whitespace before the separator.
    At(usize),
}

#[derive(Clone, Debug, Default)]
struct Table {
    lines: Vec<TableLine>,
    /// Whitespace between tokens: (from, to, kept as written).
    gaps: Vec<(usize, usize, bool)>,
    /// Column separators: (column once double spaces collapse, padding).
    ampersands: Vec<(usize, Before)>,
}

struct Formatter<'a> {
    text: &'a [u8],
    options: &'a FormatOptions,
    wrapmin: usize,
    out: Formatted,
    unsorted: bool,

    indent: i32,
    verbatim: Option<(usize, usize)>,
    ignore: bool,
    previous_blank: bool,
    frames: Vec<Frame>,
    /// Environment frames in `frames`.
    environments: usize,
    /// Frames not pushed past `MAX_FRAMES`, so pops stay matched.
    overflow: usize,
    /// The tabular the lexer is in: its depth in the environment stack, and
    /// the frames open directly inside it (`&` and `\\` there are its own).
    lexed_table: Option<(usize, usize)>,
    /// The table whose lines wait to be aligned.
    table: Option<Table>,
    line: usize,
    first_negative: Option<usize>,
    last_zero: usize,

    tokens: Vec<Token>,
    stack: Vec<Piece>,
    line_break: &'static str,
}

#[inline]
fn is_space(byte: u8) -> bool {
    byte == b' ' || byte == b'\t'
}

#[inline]
fn letter_or_at(byte: u8) -> bool {
    byte.is_ascii_alphabetic() || byte == b'@'
}

/// The length of the UTF-8 sequence that starts with `byte`.
#[inline]
fn utf8_len(byte: u8) -> usize {
    match byte {
        0xf0..=0xff => 4,
        0xe0..=0xef => 3,
        0xc0..=0xdf => 2,
        _ => 1,
    }
}

/// The offset of the next `\n` at or after `from`, or the length.
#[inline]
fn find_newline(text: &[u8], from: usize) -> usize {
    const LOW: u64 = 0x0101_0101_0101_0101;
    const HIGH: u64 = 0x8080_8080_8080_8080;
    const NEWLINES: u64 = LOW * b'\n' as u64;
    let mut i = from;
    while i + 8 <= text.len() {
        let mut word = [0; 8];
        word.copy_from_slice(&text[i..i + 8]);
        let x = u64::from_le_bytes(word) ^ NEWLINES;
        let found = x.wrapping_sub(LOW) & !x & HIGH;
        if found != 0 {
            return i + (found.trailing_zeros() / 8) as usize;
        }
        i += 8;
    }
    while i < text.len() && text[i] != b'\n' {
        i += 1;
    }
    i
}

/// The last space to wrap at in `text`, which starts at `column`, before the
/// column `boundary`. `None` if there is none or `wrap` must look at each
/// character: the text isn't ASCII, has a tab or doesn't start with a word.
fn last_space(text: &[u8], boundary: usize, column: usize) -> Option<usize> {
    // The last character of the line is never a place to wrap.
    let end = boundary.checked_sub(column)?.min(text.len() - 1);
    let head = &text[..end];
    if matches!(text[0], b' ' | b'%') || !head.is_ascii() || head.contains(&b'\t') {
        return None;
    }
    // A control space, `\ `, isn't one either.
    (1..end)
        .rev()
        .find(|&at| head[at] == b' ' && head[at - 1] != b'\\')
}

fn ends_with(text: &[u8], suffix: &[u8]) -> bool {
    text.len() >= suffix.len() && &text[text.len() - suffix.len()..] == suffix
}

impl<'a> Formatter<'a> {
    fn new(text: &'a [u8], options: &'a FormatOptions) -> Self {
        Self {
            text,
            options,
            wrapmin: options.resolved_wrapmin(),
            out: Formatted::default(),
            unsorted: false,
            indent: 0,
            verbatim: None,
            ignore: false,
            previous_blank: false,
            frames: Vec::new(),
            environments: 0,
            overflow: 0,
            table: None,
            lexed_table: None,
            line: 0,
            first_negative: None,
            last_zero: 1,
            tokens: Vec::new(),
            stack: Vec::new(),
            line_break: "\n",
        }
    }

    fn run(mut self) -> Formatted {
        let text = self.text;
        let len = text.len();
        let Some(last) = text
            .iter()
            .rposition(|&byte| !matches!(byte, b' ' | b'\t' | b'\n' | b'\r'))
        else {
            if len > 0 {
                self.edit(0, len, "\n");
            }
            return self.out;
        };
        let mut start = 0;
        loop {
            self.line += 1;
            let newline = find_newline(text, start);
            let after = if newline < len { newline + 1 } else { len };
            let end = if newline < len && newline > start && text[newline - 1] == b'\r' {
                newline - 1
            } else {
                newline
            };
            self.line_break = if end < newline { "\r\n" } else { "\n" };
            if after > last {
                // The last line with content: exactly one line break after it.
                let end = end.max(last + 1);
                self.process_line(start, end, after);
                if after == end {
                    self.edit(end, end, "\n");
                } else if after < len {
                    self.edit(after, len, "");
                }
                break;
            }
            self.process_line(start, end, after);
            start = after;
        }
        if let Some(table) = self.table.take() {
            // A tabular that never ends: emit its lines unaligned.
            self.finish_table(table, false);
        }
        // Below zero was reported where it happened.
        if self.indent > 0 {
            let line = self.last_zero;
            self.warn(
                line,
                "Indentation doesn't return to zero by the end of the file: something opened after this line isn't closed.",
            );
        }
        self.out.warnings.sort_by_key(|warning| warning.line);
        if self.unsorted {
            self.out.edits.sort_by_key(|edit| edit.from);
        }
        self.out
    }

    fn warn(&mut self, line: usize, message: &'static str) {
        self.out.warnings.push(FormatWarning { line, message });
    }

    fn edit(&mut self, from: usize, to: usize, text: &str) {
        let start = self.out.inserted.len() as u32;
        self.out.inserted.push_str(text);
        self.push_edit(from, to, start);
    }

    fn push_edit(&mut self, from: usize, to: usize, start: u32) {
        if let Some(last) = self.out.edits.last()
            && last.to > from
        {
            self.unsorted = true;
        }
        let end = self.out.inserted.len() as u32;
        self.out.edits.push(FormatEdit {
            from,
            to,
            text: start..end,
        });
    }

    fn math(&self) -> bool {
        self.frames.last().is_some_and(|frame| frame.math)
    }

    fn push_frame(&mut self, kind: FrameKind, math: bool) {
        if self.frames.len() >= MAX_FRAMES {
            self.overflow += 1;
            return;
        }
        if matches!(kind, FrameKind::Environment { .. }) {
            self.environments += 1;
        }
        self.frames.push(Frame { kind, math });
    }

    /// Pop the innermost frame if it is `kind` (math delimiters).
    fn pop_if(&mut self, kind: FrameKind) -> bool {
        if self.frames.last().is_some_and(|frame| frame.kind == kind) {
            self.frames.pop();
            return true;
        }
        false
    }

    fn close_group(&mut self) {
        if self.overflow > 0 {
            self.overflow -= 1;
            return;
        }
        if let Some(index) = self.frames.iter().rposition(|frame| {
            matches!(frame.kind, FrameKind::Group | FrameKind::Environment { .. })
        }) && self.frames[index].kind == FrameKind::Group
        {
            self.frames.truncate(index);
        }
    }

    fn close_environment(&mut self, name: &[u8]) {
        let text = self.text;
        if let Some(index) = self.frames.iter().rposition(|frame| match frame.kind {
            FrameKind::Environment { from, to } => &text[from as usize..to as usize] == name,
            _ => false,
        }) {
            let removed = self.frames[index..]
                .iter()
                .filter(|frame| matches!(frame.kind, FrameKind::Environment { .. }))
                .count();
            self.environments -= removed;
            self.frames.truncate(index);
        }
    }

    /// A paragraph break ends inline and display math that is still open.
    fn paragraph_break(&mut self) {
        if let Some(index) = self.frames.iter().position(|frame| {
            matches!(
                frame.kind,
                FrameKind::Dollar
                    | FrameKind::DoubleDollar
                    | FrameKind::Parenthesis
                    | FrameKind::Bracket
            )
        }) {
            let removed = self.frames[index..]
                .iter()
                .filter(|frame| matches!(frame.kind, FrameKind::Environment { .. }))
                .count();
            self.environments -= removed;
            self.frames.truncate(index);
        }
    }

    fn is_name(&self, name: &[u8], list: &[String]) -> bool {
        list.iter().any(|item| item.as_bytes() == name)
    }

    fn paragraph_environment(&self, name: &[u8]) -> bool {
        PARAGRAPH_ENVIRONMENTS.contains(&name) || self.is_name(name, &self.options.lists)
    }

    fn process_line(&mut self, start: usize, end: usize, after: usize) {
        let text = self.text;
        if let Some((from, to)) = self.verbatim {
            if self.ends_verbatim(start, end, &text[from..to]) {
                self.verbatim = None;
            }
            self.previous_blank = false;
            return;
        }
        let mut trimmed = end;
        while trimmed > start && is_space(text[trimmed - 1]) {
            trimmed -= 1;
        }
        let line = &text[start..trimmed];
        let mut preserve = self.ignore;
        if line.ends_with(b"% tex-fmt: skip")
            || line.ends_with(b"% tex-fmt: off")
            || line.ends_with(b"% tex-fmt: on")
        {
            let directive = if ends_with(line, SKIP) {
                SKIP
            } else if ends_with(line, OFF) {
                OFF
            } else {
                ON
            };
            let percent = trimmed - directive.len();
            let escaped = text[start..percent]
                .iter()
                .rev()
                .take_while(|&&byte| byte == b'\\')
                .count();
            if escaped % 2 == 0 {
                preserve = true;
                if directive == OFF {
                    if self.ignore {
                        self.warn(
                            self.line,
                            "`% tex-fmt: off` inside a block that is already off.",
                        );
                    }
                    self.ignore = true;
                } else if directive == ON {
                    if !self.ignore {
                        self.warn(
                            self.line,
                            "`% tex-fmt: on` without a `% tex-fmt: off` before it.",
                        );
                    }
                    self.ignore = false;
                }
            }
        }
        if preserve {
            // Skipped lines keep every byte, but still open verbatim
            // environments and math.
            self.tokens.clear();
            self.lex(start, end, start, false);
            self.previous_blank = false;
            return;
        }
        let mut first = start;
        while first < end && is_space(text[first]) {
            first += 1;
        }
        if first == end {
            if self.previous_blank {
                self.edit(start, after, "");
            } else if end > start {
                self.edit(start, end, "");
            }
            self.previous_blank = true;
            self.paragraph_break();
            return;
        }
        self.previous_blank = false;
        self.tokens.clear();
        let lexed = self.lex(first, end, first, true);
        if lexed.verbatim {
            // A line that opens a verbatim environment is kept as written.
            return;
        }
        // The end of the content: trailing whitespace goes, except after a
        // control space, or in a `\verb` that runs to the end of the line.
        let mut content_end = trimmed;
        if trimmed < end {
            let in_comment = lexed.comment.is_some();
            let verbatim_to_end = self
                .tokens
                .last()
                .is_some_and(|token| token.kind == Kind::Verbatim && token.to as usize >= end);
            if verbatim_to_end {
                content_end = end;
            } else if !in_comment {
                let escaped = text[first..trimmed]
                    .iter()
                    .rev()
                    .take_while(|&&byte| byte == b'\\')
                    .count();
                if escaped % 2 == 1 {
                    content_end = trimmed + 1;
                }
            }
        }
        self.segment(start, first, content_end, lexed);
        if content_end < end {
            self.edit(content_end, end, "");
        }
    }

    /// Whether the line has `\end{name}` outside a comment.
    fn ends_verbatim(&self, start: usize, end: usize, name: &[u8]) -> bool {
        let text = self.text;
        let mut i = start;
        while i + 4 <= end {
            if text[i] == b'\\'
                && &text[i + 1..i + 4] == b"end"
                && let Some((from, to, _)) = self.braced_name(i + 4, end)
                && &text[from..to] == name
            {
                return true;
            }
            i += 1;
        }
        false
    }

    /// `{name}` after optional spaces: the trimmed name and the offset after
    /// the closing brace.
    fn braced_name(&self, mut i: usize, end: usize) -> Option<(usize, usize, usize)> {
        let text = self.text;
        while i < end && is_space(text[i]) {
            i += 1;
        }
        if i >= end || text[i] != b'{' {
            return None;
        }
        let open = i + 1;
        let mut j = open;
        while j < end {
            match text[j] {
                b'}' => {
                    let mut from = open;
                    let mut to = j;
                    while from < to && is_space(text[from]) {
                        from += 1;
                    }
                    while to > from && is_space(text[to - 1]) {
                        to -= 1;
                    }
                    return (from < to).then_some((from, to, j + 1));
                }
                b'\n' | b'\r' | b'%' | b'\\' | b'{' | b'$' | b'[' | b']' => return None,
                _ => j += 1,
            }
        }
        None
    }

    fn token(&mut self, from: usize, to: usize, kind: Kind) {
        self.tokens.push(Token {
            from: from as u32,
            to: to as u32,
            kind,
        });
    }

    /// Split before `at` if a line break there can't add a space token.
    fn split(&mut self, at: usize, line_start: usize, drops_space: bool, previous: Previous) {
        if at == line_start {
            return;
        }
        let split = is_space(self.text[at - 1])
            || drops_space
            || match previous {
                Previous::None => false,
                Previous::Other { math } => math,
                Previous::ControlWord => true,
                Previous::Environment { paragraph, math } => paragraph || math,
            };
        if split {
            self.token(at, at, Kind::Split);
        }
    }

    /// Lex `from..end` (one line), updating math, environment and verbatim
    /// state, and, with `emit`, recording the tokens formatting needs.
    fn lex(&mut self, from: usize, end: usize, line_start: usize, emit: bool) -> Lexed {
        let text = self.text;
        let mut lexed = Lexed::default();
        let mut previous = Previous::None;
        let mut text_group = false;
        let mut i = from;
        while i < end {
            let byte = text[i];
            if !SPECIAL[byte as usize] {
                let run = i;
                i += 1 + ordinary_len(&text[i + 1..end]);
                // A run that starts after a special byte with a space may be all
                // spaces; one that starts with anything else has content.
                if !is_space(text[run])
                    || !is_space(text[i - 1])
                    || text[run..i].iter().any(|&b| !is_space(b))
                {
                    previous = Previous::Other { math: self.math() };
                    text_group = false;
                }
                continue;
            }
            match byte {
                b'\t' => {
                    lexed.tab = true;
                    if emit {
                        self.token(i, i + 1, Kind::Tab);
                    }
                    i += 1;
                    continue;
                }
                b'%' => {
                    lexed.comment = Some(i);
                    if emit {
                        self.token(i, end, Kind::Comment);
                    }
                    if !lexed.tab && text[i..end].contains(&b'\t') {
                        lexed.tab = true;
                    }
                    break;
                }
                b'{' => {
                    if emit {
                        self.token(i, i + 1, Kind::Open);
                    }
                    let math = self.math() && !text_group;
                    self.push_frame(FrameKind::Group, math);
                    i += 1;
                }
                b'}' => {
                    if emit {
                        self.token(i, i + 1, Kind::Close);
                    }
                    self.close_group();
                    i += 1;
                }
                b'(' | b'[' => {
                    if emit {
                        self.token(i, i + 1, Kind::Open);
                    }
                    i += 1;
                }
                b')' | b']' => {
                    if emit {
                        self.token(i, i + 1, Kind::Close);
                    }
                    i += 1;
                }
                b'$' => {
                    if i + 1 < end && text[i + 1] == b'$' {
                        if !self.pop_if(FrameKind::DoubleDollar) {
                            self.push_frame(FrameKind::DoubleDollar, true);
                        }
                        i += 2;
                    } else {
                        if !self.pop_if(FrameKind::Dollar) {
                            self.push_frame(FrameKind::Dollar, true);
                        }
                        i += 1;
                    }
                }
                b'&' => {
                    if emit
                        && self
                            .lexed_table
                            .is_some_and(|(_, frames)| frames == self.frames.len())
                    {
                        self.token(i, i + 1, Kind::Ampersand);
                    }
                    i += 1;
                }
                _ => {
                    // A backslash.
                    if i + 1 >= end {
                        i += 1;
                        previous = Previous::Other { math: self.math() };
                        continue;
                    }
                    let next = text[i + 1];
                    if !letter_or_at(next) {
                        let length = 1 + utf8_len(next);
                        match next {
                            b'{' | b'(' | b'[' if emit => self.token(i, i + 2, Kind::Open),
                            b'}' | b')' | b']' if emit => self.token(i, i + 2, Kind::Close),
                            _ => {}
                        }
                        match next {
                            b'(' => self.push_frame(FrameKind::Parenthesis, true),
                            b'[' => self.push_frame(FrameKind::Bracket, true),
                            b')' => {
                                self.pop_if(FrameKind::Parenthesis);
                            }
                            b']' => {
                                self.pop_if(FrameKind::Bracket);
                            }
                            b'\\' if emit && self.options.format_tables => {
                                self.row_end(i + 2, end);
                            }
                            _ => {}
                        }
                        previous = Previous::Other { math: self.math() };
                        text_group = false;
                        i += length;
                        continue;
                    }
                    let mut j = i + 2;
                    while j < end && letter_or_at(text[j]) {
                        j += 1;
                    }
                    let star = j < end && text[j] == b'*';
                    let name = &text[i + 1..j];
                    let after = j + usize::from(star);
                    let command = classify(name);
                    if !star
                        && matches!(command, Command::Begin | Command::End)
                        && let Some((name_from, name_to, close)) = self.braced_name(j, end)
                    {
                        let begin = command == Command::Begin;
                        if self
                            .environment(begin, i, name_from, name_to, line_start, previous, emit)
                        {
                            lexed.verbatim = true;
                            return lexed;
                        }
                        let paragraph = self.paragraph_environment(&text[name_from..name_to]);
                        previous = Previous::Environment {
                            paragraph,
                            math: begin && self.math(),
                        };
                        text_group = false;
                        i = close;
                        continue;
                    }
                    if command == Command::Verbatim
                        && let Some(to) = self.inline_verbatim(name, after, end)
                    {
                        if emit {
                            self.token(i, to, Kind::Verbatim);
                        }
                        previous = Previous::Other { math: false };
                        text_group = false;
                        i = to;
                        continue;
                    }
                    if emit {
                        let item = command == Command::Item;
                        let section =
                            command == Command::Section && after < end && text[after] == b'{';
                        if item || section {
                            self.split(i, line_start, true, previous);
                        }
                        if item {
                            self.token(i, after, Kind::Item);
                        }
                    }
                    text_group = self.math() && text_in_math(name);
                    previous = if star {
                        Previous::Other { math: self.math() }
                    } else {
                        Previous::ControlWord
                    };
                    i = after;
                }
            }
            if byte != b'\\' {
                previous = Previous::Other { math: self.math() };
                text_group = false;
            }
        }
        lexed
    }

    /// `\begin{name}` or `\end{name}` at `at`. Returns whether it opens a
    /// verbatim environment.
    #[allow(clippy::too_many_arguments)]
    fn environment(
        &mut self,
        begin: bool,
        at: usize,
        name_from: usize,
        name_to: usize,
        line_start: usize,
        previous: Previous,
        emit: bool,
    ) -> bool {
        let text = self.text;
        let name = &text[name_from..name_to];
        let options = self.options;
        let kind = environment_kind(name);
        if begin && (kind == EnvironmentKind::Verbatim || self.is_name(name, &options.verbatims)) {
            self.verbatim = Some((name_from, name_to));
            return true;
        }
        let no_indent = self.is_name(name, &options.no_indent_envs);
        let levels = 1 + i8::from(self.is_name(name, &options.lists));
        if emit {
            let paragraph = self.paragraph_environment(name);
            self.split(at, line_start, paragraph, previous);
        }
        if begin {
            if emit {
                self.token(at, at, Kind::Begin { levels, no_indent });
            }
            let math = match kind {
                EnvironmentKind::Math => true,
                EnvironmentKind::Code | EnvironmentKind::Verbatim => false,
                EnvironmentKind::Text => self.math(),
            };
            self.push_frame(
                FrameKind::Environment {
                    from: name_from as u32,
                    to: name_to as u32,
                },
                math,
            );
            if options.format_tables && emit && name == b"tabular" && self.lexed_table.is_none() {
                self.lexed_table = Some((self.environments, self.frames.len()));
                self.token(at, at, Kind::TableBegin);
            }
        } else {
            if emit {
                self.token(at, at, Kind::End { levels, no_indent });
            }
            self.close_environment(name);
            if self
                .lexed_table
                .is_some_and(|(level, _)| level > self.environments)
            {
                self.lexed_table = None;
                if emit {
                    self.token(at, at, Kind::TableEnd);
                } else if let Some(table) = self.table.take() {
                    // A table that ends on a skipped line.
                    self.finish_table(table, true);
                }
            }
        }
        false
    }

    /// The end of `\verb|...|`, `\lstinline`, or `\mintinline` whose
    /// arguments start at `i`: to the closing delimiter, or the end of the line.
    fn inline_verbatim(&self, name: &[u8], mut i: usize, end: usize) -> Option<usize> {
        let text = self.text;
        let skip_options = |mut i: usize| {
            if i < end && text[i] == b'[' {
                while i < end && text[i] != b']' {
                    i += 1;
                }
                i += usize::from(i < end);
            }
            i
        };
        let braces = name == b"lstinline" || name == b"mintinline";
        if braces {
            i = skip_options(i);
        }
        if name == b"mintinline"
            && let Some((_, _, close)) = self.braced_name(i, end)
        {
            // \mintinline[options]{language}{code} or |code|
            i = close;
        }
        if i >= end {
            return None;
        }
        let delimiter = text[i];
        if letter_or_at(delimiter) || is_space(delimiter) || (delimiter == b'{' && !braces) {
            return None;
        }
        let length = utf8_len(delimiter);
        let open = &text[i..(i + length).min(end)];
        let mut j = i + length;
        while j < end {
            let size = utf8_len(text[j]);
            let closed = if delimiter == b'{' {
                text[j] == b'}'
            } else {
                text[j..].starts_with(open)
            };
            j += size;
            if closed {
                return Some(j.min(end));
            }
        }
        Some(end)
    }

    /// After `\\` in the aligned table: split the row if more content
    /// follows a space on the line.
    fn row_end(&mut self, after: usize, end: usize) {
        let text = self.text;
        if self
            .lexed_table
            .is_none_or(|(_, frames)| frames != self.frames.len())
        {
            return;
        }
        if after >= end || !is_space(text[after]) {
            return;
        }
        let mut next = after;
        while next < end && is_space(text[next]) {
            next += 1;
        }
        if next < end && text[next] != b'%' {
            self.token(next, next, Kind::Split);
        }
    }

    /// Split the line into pieces at the split tokens, then indent each.
    fn segment(&mut self, line_start: usize, first: usize, content_end: usize, lexed: Lexed) {
        let text = self.text;
        let mut piece = Piece {
            leading: (line_start, first),
            newline: false,
            comment: false,
            from: first,
            to: content_end,
        };
        let mut index = 0;
        while index < self.tokens.len() {
            let token = self.tokens[index];
            index += 1;
            if token.kind != Kind::Split {
                continue;
            }
            let at = token.from as usize;
            if at <= piece.from || at >= content_end {
                continue;
            }
            let mut gap = at;
            while gap > piece.from && is_space(text[gap - 1]) {
                gap -= 1;
            }
            piece.to = gap;
            self.pieces(piece, lexed);
            piece = Piece {
                leading: (gap, at),
                newline: true,
                comment: false,
                from: at,
                to: content_end,
            };
        }
        self.pieces(piece, lexed);
    }

    /// Indent a piece, wrapping it into more lines where it is too long.
    fn pieces(&mut self, mut piece: Piece, lexed: Lexed) {
        // The rest of each wrapped line waits here; the first part goes on.
        let waiting = self.stack.len();
        // Once a line wraps, the counts of every rest of it, so that each
        // wrap doesn't count the whole rest again: that made wrapping one long
        // line quadratic.
        let mut rests: Option<Rests> = None;
        loop {
            let counts = rests
                .as_ref()
                .and_then(|rests| self.rest_counts(rests, &piece))
                .unwrap_or_else(|| self.counts(piece.from, piece.to));
            let table_line = self.table.is_some() || counts.table_begin;
            let (visual, raw) = self.visual(&counts);
            let width = visual * usize::from(self.options.tabsize);
            if self.options.wrap
                && !(table_line && self.options.format_tables)
                && self.too_long(&piece, width, lexed.tab)
                && let Some((head_end, rest)) = self.wrap(&piece, width, lexed)
            {
                if rests.as_ref().is_none_or(|rests| rests.to != rest.to) {
                    rests = Some(self.rests(piece.from, rest.to));
                }
                self.stack.push(rest);
                piece.to = head_end;
                continue;
            }
            self.emit(&piece, &counts, visual, raw, table_line, lexed.tab);
            if self.stack.len() == waiting {
                break;
            }
            piece = self.stack.pop().expect("a waiting piece");
        }
    }

    /// The counts of `from..to` and of each part of it that starts at a later
    /// token, worked out from the last token back.
    fn rests(&self, from: usize, to: usize) -> Rests {
        let first = self
            .tokens
            .partition_point(|token| (token.from as usize) < from);
        let end = first + self.tokens[first..].partition_point(|token| (token.from as usize) < to);
        let mut counts = alloc::vec![Counts::default(); end - first + 1];
        for index in (first..end).rev() {
            let mut count = counts[index - first + 1];
            // Each token adds to the running total. The most closed is either
            // what this token closes, or what the rest closes after it.
            let (brackets, environment) = match self.tokens[index].kind {
                Kind::Open => (1, 0),
                Kind::Close => (-1, 0),
                Kind::Begin { levels, no_indent } if !no_indent => (0, i32::from(levels)),
                Kind::End {
                    no_indent: true, ..
                } => {
                    count.no_indent_end = true;
                    (0, 0)
                }
                Kind::End { levels, .. } => (0, -i32::from(levels)),
                Kind::Item => {
                    count.item = true;
                    (0, 0)
                }
                Kind::TableBegin => {
                    count.table_begin = true;
                    (0, 0)
                }
                Kind::TableEnd => {
                    count.table_end = true;
                    (0, 0)
                }
                _ => (0, 0),
            };
            count.brackets += brackets;
            count.closed = (count.closed - brackets).max(0);
            count.environment += environment;
            count.ends = (count.ends - environment).max(0);
            counts[index - first] = count;
        }
        Rests { to, first, counts }
    }

    /// The counts of `piece` from `rests`, if it is one of them.
    fn rest_counts(&self, rests: &Rests, piece: &Piece) -> Option<Counts> {
        if piece.to != rests.to {
            return None;
        }
        let start = self
            .tokens
            .partition_point(|token| (token.from as usize) < piece.from);
        let counts = *rests.counts.get(start.checked_sub(rests.first)?)?;
        debug_assert_eq!(counts, self.counts(piece.from, piece.to));
        Some(counts)
    }

    fn counts(&self, from: usize, to: usize) -> Counts {
        let mut counts = Counts::default();
        let start = self
            .tokens
            .partition_point(|token| (token.from as usize) < from);
        for token in &self.tokens[start..] {
            if token.from as usize >= to {
                break;
            }
            match token.kind {
                Kind::Open => counts.brackets += 1,
                Kind::Close => {
                    counts.brackets -= 1;
                    counts.closed = counts.closed.max(-counts.brackets);
                }
                Kind::Begin { levels, no_indent } if !no_indent => {
                    counts.environment += i32::from(levels);
                }
                Kind::End { levels, no_indent } => {
                    if no_indent {
                        counts.no_indent_end = true;
                    } else {
                        counts.environment -= i32::from(levels);
                        counts.ends = counts.ends.max(-counts.environment);
                    }
                }
                Kind::Item => counts.item = true,
                Kind::TableBegin => counts.table_begin = true,
                Kind::TableEnd => counts.table_end = true,
                _ => {}
            }
        }
        counts
    }

    /// The piece's indentation level, and the level before clamping at zero.
    fn visual(&self, counts: &Counts) -> (usize, i32) {
        let back = if self.indent == 0 {
            0
        } else if counts.ends > 0 {
            counts.ends
        } else if counts.no_indent_end {
            0
        } else {
            i32::from(counts.item)
        };
        let raw = self.indent - back - counts.closed;
        (raw.max(0) as usize, raw)
    }

    /// Whether the piece is longer than `wraplen` once indented.
    fn too_long(&self, piece: &Piece, indent: usize, tab: bool) -> bool {
        let limit = self.options.wraplen as usize;
        let prefix = if piece.comment { 2 } else { 0 };
        let bytes = piece.to - piece.from;
        if bytes + indent + prefix <= limit && !tab {
            return false;
        }
        let tab_width = if self.options.tabs {
            1
        } else {
            usize::from(self.options.tabsize)
        };
        let mut width = indent + prefix;
        // Most lines are ASCII: one more character than fits is too long.
        let over = (limit + 1).saturating_sub(width).max(1);
        if self.text[piece.from..piece.to]
            .get(..over)
            .is_some_and(|head| head.is_ascii() && !head.contains(&b'\t'))
        {
            return true;
        }
        for &byte in &self.text[piece.from..piece.to] {
            if byte & 0xc0 != 0x80 {
                width += if byte == b'\t' { tab_width } else { 1 };
                if width > limit {
                    return true;
                }
            }
        }
        false
    }

    /// Where to wrap the piece: the end of the first line and the rest.
    fn wrap(&mut self, piece: &Piece, indent: usize, lexed: Lexed) -> Option<(usize, Piece)> {
        let text = self.text;
        let options = self.options;
        let boundary = self.wrapmin.saturating_sub(indent);
        // An empty list means the default, as in tex-fmt.
        let only_space = options.wrap_chars.iter().all(|&c| c == ' ');
        let space = only_space || options.wrap_chars.contains(&' ');
        // With spaces for indentation tex-fmt turns tabs into spaces first.
        let tab_width = if options.tabs {
            1
        } else {
            usize::from(options.tabsize)
        };
        let tab_wraps = (space && !options.tabs) || options.wrap_chars.contains(&'\t');
        let verbatims = {
            let start = self
                .tokens
                .partition_point(|token| (token.to as usize) <= piece.from);
            let end = self
                .tokens
                .partition_point(|token| (token.from as usize) < piece.to);
            start..end.max(start)
        };
        let mut verbatim = verbatims.start;
        let mut column = if piece.comment { 2 } else { 0 };
        // Only the tokens that start the piece matter; looking through the
        // whole rest on every wrap made wrapping a long line quadratic.
        let at_start = self
            .tokens
            .partition_point(|token| (token.from as usize) < piece.from)
            .max(verbatims.start);
        let mut after_non_percent = !piece.comment
            && self.tokens[at_start.min(verbatims.end)..verbatims.end]
                .iter()
                .take_while(|token| token.from as usize == piece.from)
                .any(|token| token.kind == Kind::Verbatim);
        let mut previous = if piece.comment { b' ' } else { 0 };
        let mut point: Option<(usize, usize, usize)> = None;
        let mut i = piece.from;
        if only_space
            && !lexed.tab
            && verbatims
                .clone()
                .all(|index| self.tokens[index].kind != Kind::Verbatim)
            && let Some(at) = last_space(&text[piece.from..piece.to], boundary, column)
        {
            // The line wraps at the last space before the boundary, so there
            // is nothing else to look at.
            point = Some((piece.from + at, piece.from + at + 1, column + at));
            i = piece.to;
        }
        while i < piece.to {
            if column >= boundary && point.is_some() {
                break;
            }
            let byte = text[i];
            let length = utf8_len(byte).min(piece.to - i);
            // Skip `\verb` arguments. Tokens that start later wait for a later
            // `i`: going on to the end of the line made each wrap scan it all.
            while verbatim < verbatims.end
                && (self.tokens[verbatim].from as usize) <= i
                && (self.tokens[verbatim].kind != Kind::Verbatim
                    || (self.tokens[verbatim].to as usize) <= i)
            {
                verbatim += 1;
            }
            let inside = verbatim < verbatims.end && (self.tokens[verbatim].from as usize) <= i;
            let wrap_char = match byte {
                b' ' => space,
                b'\t' => tab_wraps,
                _ if only_space => false,
                _ => core::str::from_utf8(&text[i..i + length])
                    .ok()
                    .and_then(|s| s.chars().next())
                    .is_some_and(|c| options.wrap_chars.contains(&c)),
            };
            // An expanded tab is several spaces: only the first follows a
            // backslash.
            let escaped = previous == b'\\' && !(byte == b'\t' && tab_width > 1);
            if wrap_char && !escaped && !inside && i + length < piece.to {
                if after_non_percent {
                    point = Some((i, i + length, column));
                }
            } else if byte != b'%' {
                after_non_percent = true;
            }
            previous = byte;
            column += if byte == b'\t' { tab_width } else { 1 };
            i += length;
        }
        let line = self.line;
        let Some((at, after, column)) = point else {
            self.warn(line, "This line is too long and has nowhere to wrap.");
            return None;
        };
        if column > options.wraplen as usize {
            self.warn(line, "This line is too long and has nowhere to wrap.");
        }
        let mut head_end = after;
        while head_end > piece.from && is_space(text[head_end - 1]) {
            head_end -= 1;
        }
        if head_end == piece.from {
            return None;
        }
        let comment = piece.comment || lexed.comment.is_some_and(|comment| at > comment);
        // Never make a `% tex-fmt:` directive out of a wrapped comment: the
        // next run would skip or switch off lines this one formatted.
        let head = &text[piece.from..head_end];
        if [SKIP, OFF, ON].iter().any(|directive| {
            // A continuation line starts with a `% ` that isn't in the text.
            ends_with(head, directive)
                || (piece.comment && head == &directive[2..])
                || (comment && text[after..piece.to] == directive[2..])
        }) {
            return None;
        }
        let rest = if comment {
            Piece {
                leading: (head_end, after),
                newline: true,
                comment: true,
                from: after,
                to: piece.to,
            }
        } else {
            let mut from = after;
            while from < piece.to && is_space(text[from]) {
                from += 1;
            }
            Piece {
                leading: (head_end, from),
                newline: true,
                comment: false,
                from,
                to: piece.to,
            }
        };
        Some((head_end, rest))
    }

    /// Indent one output line and record its effect on the next.
    fn emit(
        &mut self,
        piece: &Piece,
        counts: &Counts,
        visual: usize,
        raw: i32,
        table_line: bool,
        tab: bool,
    ) {
        let options = self.options;
        self.indent += counts.environment + counts.brackets;
        if raw < 0 || self.indent < 0 {
            if self.first_negative.is_none() {
                self.first_negative = Some(self.line);
                self.warn(
                    self.line,
                    "Indentation goes below zero: more environments or brackets close than open.",
                );
            }
        } else if visual == 0 {
            self.last_zero = self.line;
        }
        let width = visual * usize::from(options.tabsize);
        if table_line && options.format_tables {
            self.table.get_or_insert_with(Table::default);
            self.record_table_line(piece, width);
            if counts.table_end {
                let table = self.table.take().expect("recorded");
                self.finish_table(table, true);
            }
            return;
        }
        self.indent_edit(piece, width, "");
        if tab && !options.tabs {
            self.expand_tabs(piece.from, piece.to);
        }
    }

    fn indent_edit(&mut self, piece: &Piece, width: usize, padding: &str) {
        let text = self.text;
        let character = if self.options.tabs { b'\t' } else { b' ' };
        let (from, to) = piece.leading;
        if !piece.newline
            && !piece.comment
            && padding.is_empty()
            && to - from == width
            && text[from..to].iter().all(|&byte| byte == character)
        {
            return;
        }
        let start = self.out.inserted.len() as u32;
        if piece.newline {
            self.out.inserted.push_str(self.line_break);
        }
        for _ in 0..width {
            self.out.inserted.push(character as char);
        }
        self.out.inserted.push_str(padding);
        if piece.comment {
            self.out.inserted.push_str("% ");
        }
        self.push_edit(from, to, start);
    }

    /// Replace tabs between tokens with spaces (comments and `\verb` keep theirs).
    fn expand_tabs(&mut self, from: usize, to: usize) {
        let text = self.text;
        let start = self
            .tokens
            .partition_point(|token| (token.from as usize) < from);
        let mut done = from;
        let mut index = start;
        while index < self.tokens.len() {
            let token = self.tokens[index];
            index += 1;
            let at = token.from as usize;
            if at >= to {
                break;
            }
            if token.kind != Kind::Tab || at < done {
                continue;
            }
            let mut run_from = at;
            while run_from > from && is_space(text[run_from - 1]) {
                run_from -= 1;
            }
            let mut run_to = at;
            while run_to < to && is_space(text[run_to]) {
                run_to += 1;
            }
            let start = self.out.inserted.len() as u32;
            for &byte in &text[run_from..run_to] {
                if byte == b'\t' {
                    for _ in 0..self.options.tabsize {
                        self.out.inserted.push(' ');
                    }
                } else {
                    self.out.inserted.push(' ');
                }
            }
            self.push_edit(run_from, run_to, start);
            done = run_to;
        }
    }

    /// Record a line of the aligned table: its gaps and column separators,
    /// with the columns they have once double spaces are collapsed.
    fn record_table_line(&mut self, piece: &Piece, indent: usize) {
        let text = self.text;
        let tabs = self.options.tabs;
        let mut table = self.table.take().expect("recording a table line");
        let gaps_start = table.gaps.len();
        let ampersands_start = table.ampersands.len();
        let mut index = self
            .tokens
            .partition_point(|token| (token.from as usize) < piece.from);
        let mut column = indent;
        let mut i = piece.from;
        while i < piece.to {
            while index < self.tokens.len() && (self.tokens[index].from as usize) < i {
                index += 1;
            }
            let token = self.tokens.get(index).filter(|t| t.from as usize == i);
            match token.map(|t| (t.kind, t.to as usize)) {
                // Comments keep their spacing and separators.
                Some((Kind::Comment, _)) => break,
                Some((Kind::Verbatim, to)) => {
                    let to = to.min(piece.to);
                    column += text[i..to].iter().filter(|&&b| b & 0xc0 != 0x80).count();
                    i = to;
                    continue;
                }
                Some((Kind::Ampersand, _)) => {
                    let before = if i == piece.from {
                        Before::Leading
                    } else if table.gaps.len() > gaps_start
                        && table.gaps[table.gaps.len() - 1].1 == i
                    {
                        Before::Gap(table.gaps.len() - 1)
                    } else {
                        Before::At(i)
                    };
                    table.ampersands.push((column, before));
                    column += 1;
                    i += 1;
                    continue;
                }
                _ => {}
            }
            let byte = text[i];
            if is_space(byte) {
                let mut to = i;
                while to < piece.to && is_space(text[to]) {
                    to += 1;
                }
                let run = &text[i..to];
                // tex-fmt collapses runs of spaces; with tab indentation it
                // keeps tabs.
                let kept = run == b" " || (tabs && run.contains(&b'\t'));
                table.gaps.push((i, to, kept));
                column += if kept { run.len() } else { 1 };
                i = to;
                continue;
            }
            if byte & 0xc0 != 0x80 {
                column += 1;
            }
            i += 1;
        }
        table.lines.push(TableLine {
            leading: piece.leading,
            newline: piece.newline,
            indent,
            gaps: gaps_start..table.gaps.len(),
            ampersands: ampersands_start..table.ampersands.len(),
        });
        self.table = Some(table);
    }

    /// Align the table's columns (as tex-fmt does: each line's j-th separator
    /// moves to the furthest column any line has it at, shifting the rest of
    /// the line) and emit the edits of its lines.
    fn finish_table(&mut self, table: Table, align: bool) {
        let text = self.text;
        let lines = &table.lines;
        let mut columns: Vec<usize> = table.ampersands.iter().map(|&(c, _)| c).collect();
        if align {
            let widest = lines
                .iter()
                .map(|line| line.ampersands.len())
                .max()
                .unwrap_or(0);
            for j in 0..widest {
                let target = lines
                    .iter()
                    .filter(|line| line.ampersands.len() > j)
                    .map(|line| columns[line.ampersands.start + j])
                    .max()
                    .unwrap_or(0);
                for line in lines {
                    if line.ampersands.len() > j {
                        let shift = target - columns[line.ampersands.start + j];
                        for column in &mut columns[line.ampersands.start + j..line.ampersands.end] {
                            *column += shift;
                        }
                    }
                }
            }
        }
        let mut pads: Vec<(Before, usize)> = Vec::new();
        let mut padding = String::new();
        for line in lines {
            pads.clear();
            let mut shifted = 0;
            for k in line.ampersands.clone() {
                let total = columns[k] - table.ampersands[k].0;
                if total > shifted {
                    pads.push((table.ampersands[k].1, total - shifted));
                }
                shifted = total;
            }
            let pad = |before: Before| {
                pads.iter()
                    .find(|&&(b, _)| b == before)
                    .map_or(0, |&(_, pad)| pad)
            };
            padding.clear();
            padding.extend(core::iter::repeat_n(' ', pad(Before::Leading)));
            let piece = Piece {
                leading: line.leading,
                newline: line.newline,
                comment: false,
                from: line.leading.1,
                to: line.leading.1,
            };
            self.indent_edit(&piece, line.indent, &padding);
            for gap in line.gaps.clone() {
                let (from, to, kept) = table.gaps[gap];
                let pad = pad(Before::Gap(gap));
                if kept && pad == 0 {
                    continue;
                }
                let start = self.out.inserted.len() as u32;
                if kept {
                    for &byte in &text[from..to] {
                        self.out.inserted.push(byte as char);
                    }
                } else {
                    self.out.inserted.push(' ');
                }
                self.out.inserted.extend(core::iter::repeat_n(' ', pad));
                self.push_edit(from, to, start);
            }
            for &(before, pad) in &pads {
                if let Before::At(at) = before {
                    let start = self.out.inserted.len() as u32;
                    self.out.inserted.extend(core::iter::repeat_n(' ', pad));
                    self.push_edit(at, at, start);
                }
            }
        }
        self.unsorted = true;
    }
}

#[derive(Clone, Copy, Debug, Default)]
struct Lexed {
    /// The offset of the line's comment.
    comment: Option<usize>,
    /// The line has a tab (and may be wider than its bytes).
    tab: bool,
    /// The line opens a verbatim environment and is kept as written.
    verbatim: bool,
}
