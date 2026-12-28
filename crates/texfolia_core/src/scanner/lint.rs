//! The lint rules' single pass. The scanner hands every event to `lint` as it
//! emits it; the rules share what they track in `LintState` and in each
//! frame's `FrameLint`. Both are part of the scanner's state, so incremental
//! reparsing compares and reuses them like the rest of it.
//!
//! A rule may look at the text around an event on the same line: lines never
//! straddle a checkpoint. Anything it needs from an earlier line, or must wait
//! for on a later one, lives in the state.

use alloc::sync::Arc;
use core::mem;

use crate::{
    rules::Rule,
    scanner::{
        Change, Delimiter, EnvironmentKind, Event, EventKind, FrameKind, Mode, ProblemKind,
        Scanner, Span, commands,
    },
    text::{Unit, ascii, at, is_js_space, is_word, starts_with},
};

/// Which of a rule's messages and fixes a problem gets.
pub(crate) type Variant = u8;

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) enum Shape {
    #[default]
    Upright,
    Italic,
    /// Italic, ending with an italic correction.
    Corrected,
    /// Not known: inside an unknown environment or command argument.
    Unknown,
}

impl Shape {
    fn toggle(self) -> Self {
        match self {
            Self::Upright => Self::Italic,
            Self::Italic | Self::Corrected => Self::Upright,
            Self::Unknown => Self::Unknown,
        }
    }
}

/// What a command does to the group that is its argument.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) enum Owner {
    /// No command's arguments follow.
    #[default]
    None,
    /// A known command whose argument keeps the surrounding font shape.
    Inherit,
    /// A known command that sets its argument upright, such as \footnote.
    Upright,
    /// A command that styles its argument, such as \textbf. Keeps the shape.
    Styled,
    StyledItalic,
    StyledToggle,
    StyledUpright,
    /// An unknown command: its argument may be anything.
    Opaque,
}

impl Owner {
    fn styled(self) -> bool {
        matches!(
            self,
            Self::Styled | Self::StyledItalic | Self::StyledToggle | Self::StyledUpright
        )
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) struct FrameLint {
    italic: Shape,
    /// The italic state when the group opened.
    entry: Shape,
    /// Whether a declaration in this group switched to italics.
    switched: bool,
    /// Inside an unknown command's argument or a table with math columns:
    /// skip the checks that need to know the mode.
    opaque: bool,
    /// No child has been seen yet.
    first: bool,
    /// The group's first child is a font switch such as \bf.
    font_first: bool,
    /// The group is the argument of a command that styles it, such as \textbf.
    styled: bool,
    /// The group is an argument, or a sub- or superscript.
    argument: bool,
    /// Where the group opens.
    open: usize,
    /// The command whose arguments follow in this frame.
    owner: Owner,
    /// Arguments a command still needs, and the command.
    need: u8,
    need_optional: bool,
    need_command: Span,
    /// Whether parentheses in it count toward the frame below.
    transparent: bool,
    /// Open parentheses in running text, and the outermost one.
    parens: u16,
    paren_from: usize,
}

impl FrameLint {
    pub fn remap(&mut self, change: Change) -> Option<()> {
        self.open = point(change, self.open)?;
        self.need_command = change.span(self.need_command)?;
        self.paren_from = point(change, self.paren_from)?;
        Some(())
    }
}

const FRENCH_SPACING: u8 = 1;
const AT_LETTER: u8 = 2;
const UNDERSCORE: u8 = 4;
const EXPL: u8 = 8;
const AFTER_DOCUMENT: u8 = 16;

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) struct Packages {
    /// The `{` of the package list.
    open: usize,
    /// Whether the braces are open: before them come the options.
    reading: bool,
    /// The name being read.
    name: Option<Span>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum MathClass {
    Binary,
    Comma,
    Other,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) struct LintState {
    prev: Option<Event>,
    /// Whether a check waits for the next event.
    pending: bool,
    /// Where the run of adjacent prose tokens ending at `prev` starts.
    pub(super) run_start: usize,
    /// The run before it, when only spaces on the same line separate them.
    pub(super) last_run: Option<Span>,
    flags: u8,
    command_space: Option<Span>,
    /// An abbreviation, and the kind: 0 any word, 1 a lowercase word, 2 a title.
    abbreviation: Option<(Span, u8)>,
    sentence: Option<usize>,
    display_end: Option<Span>,
    double_quote: Option<usize>,
    /// An opening `` in the paragraph that no '' has closed yet.
    curly: Option<usize>,
    single_quote: Option<(usize, u8)>,
    /// A ~ whose spaces before it were reported, so the ones after it aren't.
    tie: Option<usize>,
    /// The last significant math token's class, and pending dots.
    math_class: Option<MathClassState>,
    dots: Option<(Span, u8)>,
    double_dollar: Option<Span>,
    dollar: Option<Span>,
    packages: Option<Packages>,
    defining: Option<Defining>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct MathClassState(MathClass);

impl Default for MathClassState {
    fn default() -> Self {
        Self(MathClass::Other)
    }
}

impl LintState {
    /// The state after plain words, the last of which is `word`.
    pub(super) fn read_words(&mut self, word: Span, run_start: usize, last_run: Option<Span>) {
        self.prev = Some(Event {
            span: word,
            kind: EventKind::Text,
            mode: Mode::Text,
        });
        self.run_start = run_start;
        self.last_run = last_run;
    }

    pub fn remap(&mut self, change: Change) -> Option<()> {
        if let Some(prev) = &mut self.prev {
            prev.span = change.span(prev.span)?;
        }
        self.run_start = point(change, self.run_start)?;
        remap_span(change, &mut self.last_run)?;
        remap_span(change, &mut self.command_space)?;
        if let Some((span, _)) = &mut self.abbreviation {
            *span = change.span(*span)?;
        }
        remap_point(change, &mut self.sentence)?;
        remap_span(change, &mut self.display_end)?;
        remap_point(change, &mut self.double_quote)?;
        remap_point(change, &mut self.curly)?;
        if let Some((offset, _)) = &mut self.single_quote {
            *offset = point(change, *offset)?;
        }
        remap_point(change, &mut self.tie)?;
        if let Some((span, _)) = &mut self.dots {
            *span = change.span(*span)?;
        }
        remap_span(change, &mut self.double_dollar)?;
        remap_span(change, &mut self.dollar)?;
        if let Some(packages) = &mut self.packages {
            packages.open = point(change, packages.open)?;
            remap_span(change, &mut packages.name)?;
        }
        Some(())
    }
}

fn point(change: Change, offset: usize) -> Option<usize> {
    if offset < change.old.from {
        Some(offset)
    } else if offset >= change.old.to {
        Some(change.suffix(offset))
    } else {
        None
    }
}

fn remap_point(change: Change, offset: &mut Option<usize>) -> Option<()> {
    if let Some(offset) = offset {
        *offset = point(change, *offset)?;
    }
    Some(())
}

fn remap_span(change: Change, span: &mut Option<Span>) -> Option<()> {
    if let Some(span) = span {
        *span = change.span(*span)?;
    }
    Some(())
}

/// The whitespace between two events.
#[derive(Clone, Copy, Debug)]
struct Gap {
    span: Span,
    /// Line feeds in it.
    lf: usize,
    /// Whether it has a carriage return not followed by a line feed.
    lone_cr: bool,
    /// Where the spaces and tabs right before the event start.
    tail: usize,
    /// Where the spaces and tabs right after the previous event end.
    head: usize,
}

impl Gap {
    fn read<U: Unit>(text: &[U], from: usize, to: usize) -> Self {
        let mut lf = 0;
        let mut lone_cr = false;
        let mut head = to;
        let mut tail = from;
        for offset in from..to {
            match at(text, offset) {
                10 => {
                    lf += 1;
                    tail = offset + 1;
                    head = head.min(offset);
                }
                13 => {
                    lone_cr |= at(text, offset + 1) != 10;
                    tail = offset + 1;
                    head = head.min(offset);
                }
                _ => {}
            }
        }
        Self {
            span: Span::new(from, to),
            lf,
            lone_cr,
            tail,
            head,
        }
    }

    fn is_empty(self) -> bool {
        self.span.from == self.span.to
    }

    fn newline(self) -> bool {
        self.lf > 0 || self.lone_cr
    }

    fn blank(self) -> bool {
        self.lf >= 2
    }

    /// `[ \t]*(\r?\n[ \t]*)?`: spaces with at most one line break.
    fn soft(self) -> bool {
        self.lf <= 1 && !self.lone_cr
    }
}

fn prose(event: Event) -> bool {
    event.mode == Mode::Text
        && matches!(
            event.kind,
            EventKind::Text | EventKind::Number | EventKind::Punctuation | EventKind::Operator
        )
}

fn token(event: Event) -> bool {
    matches!(
        event.kind,
        EventKind::Text | EventKind::Number | EventKind::Punctuation | EventKind::Operator
    )
}

/// Whether the code point is a letter, as JavaScript's `\p{L}` decides.
pub(crate) fn is_letter(c: u32) -> bool {
    is_word(c) && !char::from_u32(c).is_some_and(char::is_numeric)
}

fn is_lowercase_or_digit(c: u32) -> bool {
    char::from_u32(c).is_some_and(|c| c.is_lowercase() || c.is_numeric())
}

fn is_uppercase(c: u32) -> bool {
    char::from_u32(c).is_some_and(char::is_uppercase)
}

/// Characters that start something the rules don't read as prose: a command,
/// a group, math or a comment.
fn masked_start(c: u32) -> bool {
    matches!(c, 92 | 123 | 125 | 36 | 37 | 91 | 93)
}

/// Font declarations, which change the font up to the end of the group.
pub(crate) fn declaration(name: &[u8]) -> Option<&'static str> {
    Some(match name {
        b"bfseries" | b"bf" => r"\textbf",
        b"mdseries" => r"\textmd",
        b"itshape" | b"it" => r"\textit",
        b"slshape" | b"sl" => r"\textsl",
        b"scshape" | b"sc" => r"\textsc",
        b"upshape" => r"\textup",
        b"rmfamily" | b"rm" => r"\textrm",
        b"sffamily" | b"sf" => r"\textsf",
        b"ttfamily" | b"tt" => r"\texttt",
        b"normalfont" => r"\textnormal",
        b"em" => r"\emph",
        _ => return None,
    })
}

pub(crate) fn font_switch(name: &[u8]) -> bool {
    commands::info(name).has(commands::DECLARATION)
}

/// Environments that keep the surrounding font shape. In any other, such as
/// a theorem, the shape isn't known.
fn upright_environment(name: &[u8]) -> bool {
    matches!(
        name,
        b"document"
            | b"itemize"
            | b"enumerate"
            | b"description"
            | b"center"
            | b"flushleft"
            | b"flushright"
            | b"figure"
            | b"figure*"
            | b"table"
            | b"table*"
            | b"tabular"
            | b"tabular*"
            | b"tabularx"
            | b"longtable"
            | b"minipage"
            | b"quote"
            | b"quotation"
            | b"verse"
            | b"abstract"
            | b"frame"
            | b"block"
            | b"columns"
            | b"column"
            | b"proof"
            | b"subfigure"
            | b"wrapfigure"
            | b"titlepage"
            | b"thebibliography"
            | b"appendix"
            | b"multicols"
            | b"multicols*"
    )
}

fn table_environment(name: &[u8]) -> bool {
    matches!(
        name,
        b"tabular"
            | b"tabular*"
            | b"tabularx"
            | b"tabulary"
            | b"longtable"
            | b"array"
            | b"supertabular"
            | b"tabu"
            | b"xltabular"
    )
}

/// Text accents written as control symbols, such as \' and \".
fn text_accent(c: u32) -> bool {
    matches!(c, 39 | 96 | 94 | 34 | 126 | 61 | 46)
}

/// Environments after whose \end LaTeX drops the rest of the line.
fn dropping_environment(name: &[u8]) -> bool {
    matches!(
        name,
        b"verbatim"
            | b"verbatim*"
            | b"comment"
            | b"Verbatim"
            | b"Verbatim*"
            | b"BVerbatim"
            | b"LVerbatim"
            | b"lstlisting"
            | b"minted"
    )
}

/// Display math environments, after which punctuation would start a line.
fn display_environment(name: &[u8]) -> bool {
    matches!(
        name,
        b"equation"
            | b"equation*"
            | b"align"
            | b"align*"
            | b"gather"
            | b"gather*"
            | b"multline"
            | b"multline*"
            | b"flalign"
            | b"flalign*"
            | b"alignat"
            | b"alignat*"
            | b"eqnarray"
            | b"eqnarray*"
            | b"displaymath"
    )
}

pub(crate) fn obsolete_package(name: &[u8]) -> Option<&'static str> {
    Some(match name {
        b"a4" | b"a4wide" | b"anysize" => "geometry",
        b"caption2" => "caption",
        b"doublespace" => "setspace",
        b"epsf" | b"epsfig" | b"psfig" => "graphicx",
        b"fancyheadings" => "fancyhdr",
        b"glossary" => "glossaries",
        b"isolatin" | b"isolatin1" | b"umlaut" => "inputenc",
        b"mathptm" | b"times" => "newtxtext and newtxmath",
        b"palatino" => "newpxtext and newpxmath",
        b"scrpage2" => "scrlayer-scrpage",
        b"subfigure" => "subcaption",
        b"t1enc" => "fontenc with the T1 option",
        _ => return None,
    })
}

// Variants.
pub(crate) const ABBREVIATION_WORD: Variant = 0;
pub(crate) const ABBREVIATION_TITLE: Variant = 2;
pub(crate) const ABBREVIATION_TIE: Variant = 4;
pub(crate) const QUOTES_CLOSE: Variant = 1;
pub(crate) const QUOTES_OPEN: Variant = 2;
pub(crate) const ITALIC_PUNCTUATION: Variant = 0;
pub(crate) const ITALIC_TWICE: Variant = 1;
pub(crate) const ITALIC_UPRIGHT: Variant = 2;
pub(crate) const FONT_MATH: Variant = 1;
pub(crate) const FONT_GROUP: Variant = 2;
pub(crate) const FONT_OUTER_UNSAFE: Variant = 4;
pub(crate) const FONT_ARGUMENT: Variant = 8;
pub(crate) const MATH_DOTS_TO_CDOTS: Variant = 0;
pub(crate) const MATH_DOTS_TO_LDOTS: Variant = 1;
pub(crate) const MATH_DOTS_PERIODS: Variant = 2;
pub(crate) const MODE_MATH_ONLY: Variant = 0;
pub(crate) const MODE_MATH_SYMBOL: Variant = 1;
pub(crate) const MODE_SCRIPT: Variant = 2;
pub(crate) const MODE_TEXT_ONLY: Variant = 3;
pub(crate) const PUNCTUATION_INLINE: Variant = 0;
pub(crate) const PUNCTUATION_DISPLAY: Variant = 1;
pub(crate) const SCRIPT_DIGITS: Variant = 0;
pub(crate) const SCRIPT_PARENTHESIS: Variant = 1;
pub(crate) const PAREN_UNCLOSED: Variant = 0;
pub(crate) const PAREN_UNOPENED: Variant = 1;
pub(crate) const PAREN_SPACE_BEFORE: Variant = 0;
pub(crate) const PAREN_SPACE_AFTER: Variant = 1;
pub(crate) const PAREN_NO_SPACE_INSIDE: Variant = 2;
pub(crate) const IGNORED_LINE: Variant = 0;
pub(crate) const IGNORED_DOCUMENT: Variant = 1;
pub(crate) const MATH_OPEN_BRACE: Variant = 0;
pub(crate) const MATH_CLOSE_BRACE: Variant = 1;
pub(crate) const MATH_DOLLAR: Variant = 2;

impl<U: Unit> Scanner<'_, U> {
    fn problem(&mut self, rule: Rule, variant: Variant, span: Span, aux: Span) {
        self.problems.push(super::Problem {
            span,
            kind: ProblemKind::Lint(rule, variant),
            aux,
        });
    }

    fn flag(&self, flag: u8) -> bool {
        self.state.lint.flags & flag != 0
    }

    fn set_flag(&mut self, flag: u8, on: bool) {
        if on {
            self.state.lint.flags |= flag;
        } else {
            self.state.lint.flags &= !flag;
        }
    }

    /// The code point that ends at `offset`, if it is in the BMP.
    fn before(&self, offset: usize) -> Option<u32> {
        U::bmp_before(self.text, offset)
    }

    fn after(&self, offset: usize) -> Option<u32> {
        U::bmp_at(self.text, offset)
    }

    /// The offset of the first unit at or after `from` that isn't a space or tab.
    fn skip_blanks(&self, mut from: usize) -> usize {
        while matches!(at(self.text, from), 32 | 9) {
            from += 1;
        }
        from
    }

    /// Reports the unmatched parentheses and missing arguments of a frame
    /// whose paragraph or group ends.
    #[inline(never)]
    /// The frame whose parentheses a frame's count toward: styled groups such
    /// as \textit{…} and brackets in prose don't start a scope of their own.
    fn paren_scope(&self, mut index: usize) -> usize {
        while index > 0 && self.state.lints[index].transparent {
            index -= 1;
        }
        index
    }

    fn close_scope(&mut self, index: usize) {
        let scope = self.paren_scope(index);
        let lint = self.state.lints[scope];
        if lint.parens > 0 {
            let at = lint.paren_from;
            self.problem(
                Rule::UnmatchedParenthesis,
                PAREN_UNCLOSED,
                Span::new(at, at + 1),
                Span::new(at, at + 1),
            );
        }
        self.missing_argument(index);
        let frame = &mut self.state.lints[scope];
        frame.parens = 0;
        frame.paren_from = 0;
    }

    fn missing_argument(&mut self, index: usize) {
        let lint = self.state.lints[index];
        if lint.need > 0 {
            self.problem(
                Rule::MissingArgument,
                0,
                lint.need_command,
                lint.need_command,
            );
            let frame = &mut self.state.lints[index];
            frame.need = 0;
            frame.need_command = Span::new(0, 0);
        }
    }

    pub(super) fn lint_finish(&mut self) {
        for index in (0..self.state.frames.len()).rev() {
            self.close_scope(index);
        }
    }

    /// Hands an event to the rules. Most events are words and numbers in
    /// running text, code, or comments, with nothing waiting on them: those
    /// take short paths that do only what the full one would.
    #[inline]
    pub(super) fn lint(&mut self, event: Event) {
        match (event.mode, event.kind) {
            (Mode::Text, EventKind::Text | EventKind::Number)
                if self.calm()
                    && self.plain_after(self.state.lint.prev)
                    && !(event.span.to - event.span.from == 1
                        && matches!(at(self.text, event.span.from), 120 | 88)) =>
            {
                return self.lint_word(event);
            }
            (
                Mode::Code,
                EventKind::Text
                | EventKind::Number
                | EventKind::Punctuation
                | EventKind::Operator
                | EventKind::GroupStart { .. }
                | EventKind::GroupEnd { .. },
            ) if self.calm() => {
                return self.lint_light(event);
            }
            (
                Mode::Math,
                EventKind::Text | EventKind::Number | EventKind::Operator | EventKind::Punctuation,
            ) if self.calm() && self.plain_math(event) => {
                return self.lint_math(event);
            }
            (Mode::Math, EventKind::Command) if self.calm() && self.lint_math_command(event) => {
                return;
            }
            (Mode::Math, EventKind::GroupStart { .. } | EventKind::GroupEnd { .. })
                if self.calm() =>
            {
                if self.pushed {
                    let frames = self.state.lints.len();
                    self.open_frame(event, frames - 2);
                }
                return self.lint_light(event);
            }
            (Mode::Text, EventKind::Punctuation | EventKind::Operator) => {
                // A comma or hyphen right after a word: "a, b" and "well-known".
                let text = self.text;
                if event.span.to - event.span.from == 1
                    && matches!(at(text, event.span.from), 44 | 45)
                    && at(text, event.span.to) != 45
                    && self.calm()
                    && self.state.lint.prev.is_some_and(|prev| {
                        prev.span.to == event.span.from
                            && prev.kind == EventKind::Text
                            && prev.mode == Mode::Text
                    })
                {
                    let lint = &mut self.state.lint;
                    let top = self.state.lints.len() - 1;
                    self.state.lints[top].first = false;
                    lint.tie = None;
                    lint.prev = Some(event);
                    return;
                }
            }
            (Mode::Code, EventKind::Command)
                if self.calm()
                    && !U::contains(&self.text[event.span.from..event.span.to], b'@') =>
            {
                return self.lint_light(event);
            }
            (_, EventKind::Comment) if self.calm() => {
                return self.lint_light(event);
            }
            _ => {}
        }
        self.lint_event(event);
    }

    /// Whether nothing waits on the next events, and the frame that holds
    /// the event needs no arguments.
    #[inline]
    pub(super) fn calm(&self) -> bool {
        let frames = self.state.lints.len();
        let container = if self.pushed { frames - 2 } else { frames - 1 };
        let lint = &self.state.lint;
        self.state.lints[container].need == 0
            && !lint.pending
            && lint.flags & (EXPL | AFTER_DOCUMENT) == 0
            && lint.double_quote.is_none()
            && lint.single_quote.is_none()
            && lint.dots.is_none()
            && lint.packages.is_none()
            && lint.defining.is_none()
    }

    /// Whether a word after `prev` can skip the checks that look at what is
    /// right before it: a ~, a hyphen or a number.
    #[inline]
    fn plain_after(&self, prev: Option<Event>) -> bool {
        let Some(prev) = prev else { return true };
        match prev.kind {
            EventKind::Punctuation => at(self.text, prev.span.to - 1) != 126,
            // word--word: an en dash between words.
            EventKind::Operator => {
                at(self.text, prev.span.from) != 45
                    || at(self.text, prev.span.from.wrapping_sub(1)) != 45
            }
            EventKind::Number => false,
            _ => true,
        }
    }

    /// A word or number in running text.
    fn lint_word(&mut self, event: Event) {
        let text = self.text;
        let prev = self.state.lint.prev;
        let gap = Gap::read(text, prev.map_or(0, |prev| prev.span.to), event.span.from);
        let top = self.state.lints.len() - 1;
        if gap.blank() {
            self.state.lint.curly = None;
            self.close_scope(top);
        }
        self.state.lints[top].first = false;
        if event.kind == EventKind::Text
            && text[event.span.from..event.span.to]
                .iter()
                .any(|unit| unit.code() == 0xb4)
        {
            self.acute_accents(event);
        }
        let adjacent = gap.is_empty() && prev.is_some();
        if !gap.newline()
            && let Some(prev) = prev
            && prev.mode == Mode::Text
            && token(prev)
            && gap.span.to - gap.span.from >= 2
        {
            self.problem(Rule::MultipleSpaces, 0, gap.span, gap.span);
        }
        let lint = &mut self.state.lint;
        if !(adjacent && prev.is_some_and(prose)) {
            lint.last_run = match prev {
                Some(prev) if prose(prev) && !gap.newline() => {
                    Some(Span::new(lint.run_start, prev.span.to))
                }
                _ => None,
            };
            lint.run_start = event.span.from;
        }
        lint.tie = None;
        lint.prev = Some(event);
    }

    /// Whether a token in math needs none of the checks that look around it:
    /// scripts, --, ... and punctuation before the end of math.
    #[inline]
    fn plain_math(&self, event: Event) -> bool {
        let text = self.text;
        if let Some(prev) = self.state.lint.prev
            && prev.kind == EventKind::Operator
            && prev.span.to == event.span.from
            && matches!(at(text, prev.span.from), 94 | 95 | 45)
        {
            // x^10, x_ij, x^(a) and --.
            return false;
        }
        match event.kind {
            EventKind::Operator => match at(text, event.span.from) {
                // x)^2 needs the event before it.
                94 | 95 => !self.state.lint.prev.is_some_and(|prev| {
                    prev.mode == Mode::Math
                        && matches!(prev.kind, EventKind::Punctuation | EventKind::Escape)
                }),
                _ => true,
            },
            EventKind::Punctuation => {
                // Dots, and a mark right before $ or \).
                let last = at(text, event.span.to - 1);
                !(U::contains(&text[event.span.from..event.span.to], b'.')
                    || (matches!(last, 44 | 59) && matches!(at(text, event.span.to), 36 | 92)))
            }
            _ => true,
        }
    }

    /// A token in math that needs only the class of symbol for the dots after
    /// it: no dots wait for it.
    fn lint_math(&mut self, event: Event) {
        let text = self.text;
        let prev = self.state.lint.prev;
        let top = self.state.lints.len() - 1;
        if Gap::read(text, prev.map_or(0, |prev| prev.span.to), event.span.from).blank() {
            self.close_scope(top);
        }
        self.state.lints[top].first = false;
        let last = at(text, event.span.to - 1);
        let class = match event.kind {
            EventKind::Operator if matches!(last, 43 | 45 | 61 | 60 | 62) => MathClass::Binary,
            EventKind::Punctuation if matches!(last, 44 | 59) => MathClass::Comma,
            _ => MathClass::Other,
        };
        let lint = &mut self.state.lint;
        lint.math_class = Some(MathClassState(class));
        lint.last_run = None;
        lint.run_start = 0;
        lint.tie = None;
        lint.prev = Some(event);
    }

    /// A command in math that only symbols: no font switch, accent,
    /// delimiter or primitive. Returns false to leave it to the full path.
    fn lint_math_command(&mut self, event: Event) -> bool {
        let text = self.text;
        let span = event.span;
        let mut buffer = [0; 32];
        let full = self.command_name(span, &mut buffer);
        let name = full.strip_suffix(b"*").unwrap_or(full);
        let info = commands::info(name);
        if info.flags
            & (commands::OLD_FONT
                | commands::DECLARATION
                | commands::TEXT_ONLY
                | commands::MATH_ACCENT
                | commands::DELIMITER
                | commands::PRIMITIVE
                | commands::DEFINE
                | commands::SWITCH
                | commands::PACKAGE
                | commands::DOTS)
            != 0
            || name.contains(&b'@')
        {
            return false;
        }
        let prev = self.state.lint.prev;
        let top = self.state.lints.len() - 1;
        if Gap::read(text, prev.map_or(0, |prev| prev.span.to), span.from).blank() {
            self.close_scope(top);
        }
        let lint = &mut self.state.lints[top];
        lint.first = false;
        lint.owner = info.owner;
        if info.arguments > 0 && !lint.opaque {
            lint.need = info.arguments;
            lint.need_optional = info.has(commands::OPTIONAL);
            lint.need_command = span;
        }
        let lint = &mut self.state.lint;
        if !info.has(commands::SPACING) {
            let class = if info.has(commands::BINARY) {
                MathClass::Binary
            } else {
                MathClass::Other
            };
            lint.math_class = Some(MathClassState(class));
        }
        lint.last_run = None;
        lint.run_start = 0;
        lint.tie = None;
        lint.prev = Some(event);
        true
    }

    /// Code (an argument of \label, a TikZ picture, the preamble's options)
    /// or a comment: nothing to check, only what the next events need.
    /// Everything inside code is code, so the frames it opens need nothing.
    fn lint_light(&mut self, event: Event) {
        let prev = self.state.lint.prev;
        let frames = self.state.lints.len();
        let container = if self.pushed { frames - 2 } else { frames - 1 };
        if Gap::read(
            self.text,
            prev.map_or(0, |prev| prev.span.to),
            event.span.from,
        )
        .blank()
        {
            self.close_scope(container);
        }
        self.state.lints[container].first = false;
        let lint = &mut self.state.lint;
        // A comment isn't prose, so the next event starts a new run whatever
        // these hold. Clearing them keeps a run from before a block of
        // comments out of the checkpoint state: otherwise a document edited
        // above that block never matches its old state again and is rescanned
        // to the end on every keystroke.
        lint.last_run = None;
        lint.run_start = 0;
        if event.kind != EventKind::Comment {
            lint.tie = None;
        }
        lint.prev = Some(event);
    }

    #[inline(never)]
    fn lint_event(&mut self, event: Event) {
        let text = self.text;
        let pushed = self.pushed;
        let frames = self.state.frames.len();
        let container = if pushed { frames - 2 } else { frames - 1 };
        let prev = self.state.lint.prev;
        let gap = Gap::read(text, prev.map_or(0, |prev| prev.span.to), event.span.from);
        let adjacent = gap.is_empty() && prev.is_some();
        let is_prose = prose(event);

        if gap.blank() {
            self.state.lint.curly = None;
            self.state.lint.pending = false;
            self.close_scope(container);
        }
        if (gap.newline() || !is_prose)
            && (self.state.lint.double_quote.is_some() || self.state.lint.single_quote.is_some())
        {
            self.state.lint.double_quote = None;
            self.state.lint.single_quote = None;
        }
        if self.state.lint.pending {
            self.waiting(event, gap, is_prose);
        }
        let consumed =
            self.state.lints[container].need != 0 && self.arguments(event, container, pushed, gap);
        if pushed {
            self.open_frame(event, container);
        }
        let first = mem::replace(&mut self.state.lints[container].first, false);

        if self.state.lint.flags & (EXPL | AFTER_DOCUMENT) != 0 {
            // expl3 code, or the text after \end{document}: only look for the end.
            let mut buffer = [0; 32];
            if event.kind == EventKind::Command
                && ascii(&text[event.span.from + 1..event.span.to], &mut buffer)
                    == Some(b"ExplSyntaxOff")
            {
                self.set_flag(EXPL, false);
            }
            self.state.lint.prev = Some(event);
            return;
        }
        if self
            .state
            .lint
            .packages
            .is_some_and(|packages| !packages.reading)
            && event.mode == Mode::Text
            && token(event)
        {
            self.state.lint.packages = None;
        }
        if self.state.lint.defining.is_some() && event.kind != EventKind::Command {
            self.define_event(event);
        }
        match event.kind {
            EventKind::Command => self.lint_command(event, container, first, gap, consumed),
            EventKind::Escape => self.lint_escape(event, container, adjacent, consumed),
            EventKind::Text | EventKind::Number | EventKind::Punctuation | EventKind::Operator => {
                self.lint_token(event, container, gap, adjacent)
            }
            EventKind::GroupStart { optional, argument } => {
                self.lint_group_start(event, optional, argument)
            }
            EventKind::GroupEnd { optional } => self.lint_group_end(event, optional),
            EventKind::MathStart(delimiter) => self.lint_math_start(event, delimiter, pushed),
            EventKind::MathEnd(delimiter) => self.lint_math_end(event, delimiter),
            EventKind::EnvironmentStart(kind) => self.lint_environment_start(event, kind),
            EventKind::EnvironmentEnd => self.lint_environment_end(event),
            EventKind::Verbatim => self.lint_verbatim(event),
            EventKind::Comment => {}
        }

        // Tie spaces: `[ \t]+~` first, then `~[ \t]+`, without overlapping.
        if is_prose && event.kind == EventKind::Punctuation {
            self.tie_spaces(event, gap, prev);
        } else {
            if let Some(prev) = prev
                && prev.kind == EventKind::Punctuation
                && gap.head > gap.span.from
                && at(text, prev.span.to - 1) == 126
                && prose(prev)
                && self.state.lint.tie != Some(prev.span.to - 1)
            {
                let span = Span::new(gap.span.from, gap.head);
                self.problem(Rule::SpaceAroundTie, 0, span, span);
            }
            if event.kind != EventKind::Comment {
                self.state.lint.tie = None;
            }
        }

        // Math classes for dots.
        if event.mode == Mode::Math {
            if matches!(event.kind, EventKind::Text | EventKind::Number)
                && self.state.lint.dots.is_none()
            {
                self.state.lint.math_class = Some(MathClassState(MathClass::Other));
            } else {
                self.math_dots(event);
            }
        } else if event.kind != EventKind::Comment
            && (self.state.lint.math_class.is_some() || self.state.lint.dots.is_some())
        {
            self.state.lint.math_class = None;
            self.state.lint.dots = None;
        }

        // Runs of adjacent prose.
        let lint = &mut self.state.lint;
        if is_prose {
            if !(adjacent && prev.is_some_and(prose)) {
                lint.last_run = match prev {
                    Some(prev) if prose(prev) && !gap.newline() => {
                        Some(Span::new(lint.run_start, prev.span.to))
                    }
                    _ => None,
                };
                lint.run_start = event.span.from;
            }
        } else {
            // Comments too: see `lint_light`.
            lint.last_run = None;
            lint.run_start = 0;
        }
        lint.prev = Some(event);
    }

    /// Settles the checks that waited for the event after a command, an
    /// abbreviation, a sentence or a display.
    #[inline(never)]
    fn waiting(&mut self, event: Event, gap: Gap, is_prose: bool) {
        let text = self.text;
        let lint = &mut self.state.lint;
        lint.pending = false;
        let command_space = lint.command_space.take();
        let abbreviation = lint.abbreviation.take();
        let sentence = lint.sentence.take();
        let display_end = lint.display_end.take();
        let first = self.after(event.span.from);
        let soft = !gap.is_empty() && gap.soft();
        if let Some(command) = command_space
            && soft
            && gap.span.to - gap.span.from < 40
            && first.is_some_and(is_word)
        {
            self.problem(Rule::CommandSpace, 0, command, command);
        }
        if let Some((span, kind)) = abbreviation
            && soft
        {
            // "et al. \cite{x}" and "Fig. \ref{x}": a tie keeps them together.
            let reference = event.kind == EventKind::Command
                && event.mode == Mode::Text
                && reference_command(&text[event.span.from + 1..event.span.to]);
            let follows = is_prose
                && first.is_some_and(|c| match kind {
                    1 => c == 40 || is_lowercase_or_digit(c),
                    3 => c == 40 || c.wrapping_sub(48) < 10,
                    _ => c == 40 || is_word(c),
                });
            if reference {
                self.problem(Rule::AbbreviationSpacing, ABBREVIATION_TIE, span, gap.span);
            } else if follows {
                let variant = if kind == 3 { ABBREVIATION_TIE } else { kind };
                self.problem(Rule::AbbreviationSpacing, variant, span, gap.span);
            }
        }
        if let Some(at) = sentence
            && soft
            && is_prose
            && event.kind == EventKind::Text
            && first.is_some_and(is_uppercase)
        {
            self.problem(
                Rule::SentenceSpacing,
                0,
                Span::new(at, at + 1),
                Span::new(at, at),
            );
        }
        if let Some(end) = display_end
            && gap.soft()
            && is_prose
            && event.kind == EventKind::Punctuation
            && matches!(at(text, event.span.from), 46 | 44 | 59 | 58)
        {
            let span = Span::new(event.span.from, event.span.from + 1);
            self.problem(Rule::MathPunctuation, PUNCTUATION_DISPLAY, span, end);
        }
    }

    /// Counts the arguments a command still needs.
    #[inline(never)]
    fn arguments(&mut self, event: Event, container: usize, pushed: bool, gap: Gap) -> bool {
        let need = self.state.lints[container].need;
        if need == 0 || event.kind == EventKind::Comment {
            return false;
        }
        let text = self.text;
        // What ends the arguments early: a closing brace, the end of math or
        // an environment, a paragraph, & or \\.
        let closer = gap.blank()
            || match event.kind {
                EventKind::GroupEnd { .. }
                | EventKind::MathEnd(_)
                | EventKind::EnvironmentStart(_)
                | EventKind::EnvironmentEnd => true,
                EventKind::MathStart(_) => pushed,
                EventKind::Operator => at(text, event.span.from) == 38,
                EventKind::Escape => at(text, event.span.from + 1) == 92,
                EventKind::Command => {
                    starts_with(text, event.span.from, b"\\par")
                        && event.span.to - event.span.from == 4
                }
                _ => false,
            };
        if closer {
            self.missing_argument(container);
            return false;
        }
        // How many arguments the event is: a group or a command is one, and
        // each character of a token is one, as in \frac12.
        let count = match event.kind {
            EventKind::GroupStart { optional: true, .. }
                if self.state.lints[container].need_optional =>
            {
                0
            }
            EventKind::Text | EventKind::Number | EventKind::Punctuation => {
                let mut count = 0;
                let mut offset = event.span.from;
                while offset < event.span.to && count < usize::from(need) {
                    offset += U::char_len(text, offset);
                    count += 1;
                }
                count as u8
            }
            _ => 1,
        };
        let lint = &mut self.state.lints[container];
        if count > 0 {
            lint.need -= count;
            lint.need_optional = false;
        }
        if lint.need == 0 {
            lint.need_command = Span::new(0, 0);
        }
        true
    }

    #[inline(never)]
    fn open_frame(&mut self, event: Event, container: usize) {
        let parent = self.state.lints[container];
        let top = self.state.frames.len() - 1;
        let script = self.state.frames[top].script;
        let lint = &mut self.state.lints[top];
        *lint = FrameLint {
            italic: parent.italic,
            opaque: parent.opaque,
            first: true,
            open: event.span.from,
            ..FrameLint::default()
        };
        if let EventKind::GroupStart { optional, argument } = event.kind {
            lint.argument = argument || script;
            if argument {
                match parent.owner {
                    Owner::StyledItalic => lint.italic = Shape::Italic,
                    Owner::StyledToggle if !optional => {
                        lint.italic = lint.italic.toggle();
                    }
                    Owner::Upright | Owner::StyledUpright if !optional => {
                        lint.italic = Shape::Upright;
                    }
                    Owner::Opaque => {
                        lint.italic = Shape::Unknown;
                        lint.opaque = true;
                    }
                    _ => {}
                }
                lint.styled = parent.owner.styled() && !optional;
            }
            // Footnotes, captions, titles and unknown commands' arguments
            // are text of their own; other groups continue the paragraph.
            lint.transparent =
                !(argument && matches!(parent.owner, Owner::Upright | Owner::Opaque));
        }
        lint.entry = lint.italic;
    }

    fn command_name<'b>(&self, span: Span, buffer: &'b mut [u8; 32]) -> &'b [u8] {
        ascii(&self.text[span.from + 1..span.to], buffer).unwrap_or_default()
    }

    #[inline(never)]
    fn lint_command(
        &mut self,
        event: Event,
        container: usize,
        first: bool,
        gap: Gap,
        consumed: bool,
    ) {
        let text = self.text;
        let span = event.span;
        let mut buffer = [0; 32];
        let full = self.command_name(span, &mut buffer);
        let name = full.strip_suffix(b"*").unwrap_or(full);
        let info = commands::info(name);
        let mode = event.mode;

        if info.has(commands::SWITCH) {
            match name {
                b"makeatletter" => self.set_flag(AT_LETTER, true),
                b"makeatother" => self.set_flag(AT_LETTER, false),
                b"frenchspacing" => self.set_flag(FRENCH_SPACING, true),
                b"nonfrenchspacing" => self.set_flag(FRENCH_SPACING, false),
                _ => self.set_flag(EXPL, true),
            }
        }
        if name.len() > 1 && !self.flag(AT_LETTER) && name.contains(&b'@') {
            let in_code_environment = self.state.frames.iter().any(|frame| {
                matches!(
                    frame.kind,
                    FrameKind::Environment {
                        kind: EnvironmentKind::Code,
                        ..
                    }
                )
            });
            if !in_code_environment {
                self.problem(Rule::AtInCommand, 0, span, span);
            }
        }
        if self.define_command(name, info, mode) {
            return;
        }
        // A macro the document defined to print text, used before a word.
        if mode == Mode::Text && info.flags == 0 && self.defines_text(name) {
            self.state.lint.command_space = Some(span);
            self.state.lint.pending = true;
        }
        if info.has(commands::PACKAGE) {
            // Arm the reader for the package list that follows.
            self.state.lint.packages = (mode != Mode::Code).then_some(Packages {
                open: span.from,
                reading: false,
                name: None,
            });
        }
        if mode == Mode::Code {
            return;
        }

        // A new paragraph or item: parentheses don't carry over.
        if mode == Mode::Text && info.has(commands::PARAGRAPH) {
            self.close_scope(container);
        }
        let kind = self.state.frames[container].kind;
        if first && kind == FrameKind::Group && info.has(commands::DECLARATION) {
            self.state.lints[container].font_first = true;
        }
        if !consumed
            && info.arguments > 0
            && !self.state.lints[container].opaque
            && (mode == Mode::Math || !info.has(commands::MATH_ARGUMENTS))
            && self.state.lints[container].need == 0
        {
            let lint = &mut self.state.lints[container];
            lint.need = info.arguments;
            lint.need_optional = info.has(commands::OPTIONAL);
            lint.need_command = span;
        }
        self.state.lints[container].owner = info.owner;
        if info.flags == 0 {
            return;
        }

        let next = at(text, span.to);
        match mode {
            Mode::Text => {
                if info.has(commands::SPACE_EATER) {
                    self.state.lint.command_space = Some(span);
                    self.state.lint.pending = true;
                }
                if info.has(commands::FOOTNOTE) {
                    self.space_before(event, gap, Rule::FootnoteSpace);
                }
                if info.has(commands::LABEL) {
                    self.space_before(event, gap, Rule::LabelSpace);
                }
                if info.has(commands::DECLARATION) && next == 123 {
                    self.problem(Rule::FontDeclarationArgument, 0, span, span);
                }
                if info.has(commands::OLD_FONT) && next != 123 {
                    self.deprecated_font(span, container, first, 0);
                }
                // Italics.
                let lint = &mut self.state.lints[container];
                if info.has(commands::ITALIC) {
                    lint.italic = Shape::Italic;
                    // {\it x} becomes \textit{x}, which corrects itself.
                    lint.switched = !info.has(commands::OLD_FONT);
                } else if info.has(commands::TOGGLE) {
                    lint.italic = lint.italic.toggle();
                    lint.switched |= lint.italic == Shape::Italic;
                } else if info.has(commands::UPRIGHT) {
                    lint.italic = Shape::Upright;
                }
                if !lint.opaque {
                    if info.has(commands::MATH_ONLY) {
                        let variant = if info.has(commands::MATH_SYMBOL) {
                            MODE_MATH_SYMBOL
                        } else {
                            MODE_MATH_ONLY
                        };
                        self.problem(Rule::MathModeCommand, variant, span, span);
                    }
                    if info.has(commands::TEXT_ACCENT) {
                        self.dotless(span, false);
                    }
                }
                if info.has(commands::PRIMITIVE) {
                    self.problem(Rule::TexPrimitive, 0, span, span);
                }
            }
            Mode::Math => {
                if info.has(commands::OLD_FONT) {
                    self.deprecated_font(span, container, first, FONT_MATH);
                }
                if info.has(commands::TEXT_ONLY) {
                    self.problem(Rule::MathModeCommand, MODE_TEXT_ONLY, span, span);
                }
                if info.has(commands::MATH_ACCENT) {
                    self.dotless(span, true);
                }
                if info.has(commands::DELIMITER) {
                    let next = self.skip_blanks(span.to);
                    let variant = match at(text, next) {
                        123 => Some(MATH_OPEN_BRACE),
                        125 => Some(MATH_CLOSE_BRACE),
                        36 => Some(MATH_DOLLAR),
                        _ => None,
                    };
                    if let Some(variant) = variant {
                        self.problem(
                            Rule::UnescapedDelimiter,
                            variant,
                            span,
                            Span::new(next, next + 1),
                        );
                    }
                }
                if info.has(commands::PRIMITIVE) {
                    self.problem(Rule::TexPrimitive, 0, span, span);
                }
            }
            Mode::TextInMath => {
                if info.has(commands::TEXT_ACCENT) {
                    self.dotless(span, false);
                }
            }
            Mode::Code => {}
        }
    }

    /// Reports \bf, \it and the other LaTeX 2.09 switches. The fix is worked
    /// out from the text when the diagnostic is made: it depends on the rest
    /// of the group.
    #[inline(never)]
    fn deprecated_font(&mut self, span: Span, container: usize, first: bool, mut variant: Variant) {
        let frames = &self.state.frames;
        let frame = frames[container];
        let mut aux = span;
        if first && frame.kind == FrameKind::Group {
            variant |= FONT_GROUP;
            let lints = &self.state.lints;
            aux = Span::new(lints[container].open, lints[container].open + 1);
            let outer = frames[..container]
                .iter()
                .zip(lints)
                .any(|(outer, lint)| outer.kind == FrameKind::Group && lint.font_first)
                || frames[..=container]
                    .iter()
                    .zip(lints)
                    .any(|(outer, lint)| outer.kind == FrameKind::Group && lint.styled);
            if outer {
                variant |= FONT_OUTER_UNSAFE;
            }
            if lints[container].argument {
                variant |= FONT_ARGUMENT;
            }
        }
        self.problem(Rule::DeprecatedFontCommand, variant, span, aux);
    }

    /// Reports a space between a word and a command such as \footnote.
    #[inline(never)]
    fn space_before(&mut self, event: Event, gap: Gap, rule: Rule) {
        let Some(prev) = self.state.lint.prev else {
            return;
        };
        // A \label on a line of its own is layout, not a typo.
        // A \label on a line of its own is layout, not a typo.
        if gap.is_empty() || !gap.soft() || (rule == Rule::LabelSpace && gap.newline()) {
            return;
        }
        let after_text = if prose(prev) {
            !self.before(prev.span.to).is_some_and(is_js_space)
        } else {
            // After math or \textit{…}, the space shows up before the mark too.
            rule == Rule::FootnoteSpace && self.ends_inline(prev)
        };
        if !after_text {
            return;
        }
        self.problem(rule, 0, gap.span, event.span);
    }

    /// Whether an event ends inline material in running text: inline math,
    /// or a group such as \textit{word} that ends with text.
    fn ends_inline(&self, prev: Event) -> bool {
        match prev.kind {
            EventKind::MathEnd(Delimiter::Dollar | Delimiter::Parenthesis) => {
                prev.span.from < prev.span.to
            }
            EventKind::GroupEnd { optional: false } => {
                prev.mode == Mode::Text
                    && self
                        .before(prev.span.from)
                        .is_some_and(|c| is_word(c) || matches!(c, 46 | 44 | 33 | 63 | 39 | 41))
            }
            _ => false,
        }
    }

    /// Reports an accent on a dotted i or j.
    #[inline(never)]
    fn dotless(&mut self, command: Span, math: bool) {
        let text = self.text;
        let mut offset = self.skip_blanks(command.to);
        let braced = at(text, offset) == 123;
        if braced {
            offset = self.skip_blanks(offset + 1);
        }
        if !matches!(at(text, offset), 105 | 106) {
            return;
        }
        let letter = Span::new(offset, offset + 1);
        if braced && at(text, self.skip_blanks(letter.to)) != 125 {
            return;
        }
        let variant = u8::from(math) | (u8::from(braced) << 1);
        self.problem(Rule::DotlessAccent, variant, letter, command);
    }

    #[inline(never)]
    fn lint_escape(&mut self, event: Event, container: usize, adjacent: bool, consumed: bool) {
        let text = self.text;
        let span = event.span;
        let symbol = at(text, span.from + 1);
        match event.mode {
            Mode::Text | Mode::TextInMath => {
                if symbol == 47 {
                    self.italic_correction(event, container, adjacent);
                } else if text_accent(symbol) && span.to - span.from == 2 {
                    let next = at(text, span.to);
                    if matches!(next, 32 | 9 | 10 | 13 | u32::MAX) {
                        self.problem(Rule::UnintendedCommand, u8::from(symbol != 46), span, span);
                    } else {
                        self.dotless(span, false);
                        let lint = &mut self.state.lints[container];
                        if !consumed && lint.need == 0 && !lint.opaque {
                            lint.need = 1;
                            lint.need_optional = false;
                            lint.need_command = span;
                        }
                    }
                }
            }
            Mode::Math => {}
            Mode::Code => {}
        }
    }

    #[inline(never)]
    fn italic_correction(&mut self, event: Event, container: usize, adjacent: bool) {
        let text = self.text;
        let span = event.span;
        let mut next = span.to;
        while matches!(at(text, next), 123 | 125) {
            next += 1;
        }
        let state = self.state.lints[container].italic;
        let twice = self.state.lint.prev.is_some_and(|prev| {
            prev.kind == EventKind::Escape
                && starts_with(text, prev.span.from, b"\\/")
                && (adjacent
                    || text[prev.span.to..span.from]
                        .iter()
                        .all(|unit| matches!(unit.code(), 123 | 125)))
        });
        if matches!(at(text, next), 46 | 44) {
            self.problem(Rule::ItalicCorrection, ITALIC_PUNCTUATION, span, span);
        } else if twice {
            self.problem(Rule::ItalicCorrection, ITALIC_TWICE, span, span);
        } else if state == Shape::Upright && !self.state.lints[container].opaque {
            self.problem(Rule::ItalicCorrection, ITALIC_UPRIGHT, span, span);
        }
        if state == Shape::Italic {
            self.state.lints[container].italic = Shape::Corrected;
        }
    }

    fn lint_token(&mut self, event: Event, container: usize, gap: Gap, adjacent: bool) {
        match event.mode {
            Mode::Text => self.prose_token(event, container, gap, adjacent),
            Mode::Math => self.math_token(event, adjacent),
            Mode::TextInMath => {
                if event.kind == EventKind::Text {
                    self.acute_accents(event);
                }
            }
            Mode::Code => {
                if self
                    .state
                    .lint
                    .packages
                    .is_some_and(|packages| packages.reading)
                {
                    self.package_token(event, gap);
                }
            }
        }
    }

    fn acute_accents(&mut self, event: Event) {
        // ´ is U+00B4: the unit 0xB4 in UTF-16, the bytes C2 B4 in UTF-8.
        let text = self.text;
        if !U::contains(&text[event.span.from..event.span.to], 0xb4) {
            return;
        }
        for (i, &unit) in text[event.span.from..event.span.to].iter().enumerate() {
            if unit.code() != 0xb4 {
                continue;
            }
            let offset = event.span.from + i;
            let start = if self.after(offset) == Some(0xb4) {
                offset
            } else {
                offset - 1
            };
            if self.after(start) == Some(0xb4) {
                let span = Span::new(start, offset + 1);
                self.problem(Rule::AcuteAccentQuote, 0, span, span);
            }
        }
    }

    #[inline(never)]
    fn package_token(&mut self, event: Event, gap: Gap) {
        let text = self.text;
        let Some(mut packages) = self.state.lint.packages else {
            return;
        };
        if !gap.is_empty() {
            self.flush_package(&mut packages);
        }
        let mut offset = event.span.from;
        while offset < event.span.to {
            if at(text, offset) == 44 {
                self.flush_package(&mut packages);
            } else {
                packages.name = Some(match packages.name {
                    Some(name) => Span::new(name.from, offset + 1),
                    None => Span::new(offset, offset + 1),
                });
            }
            offset += 1;
        }
        self.state.lint.packages = Some(packages);
    }

    fn flush_package(&mut self, packages: &mut Packages) {
        let Some(name) = packages.name.take() else {
            return;
        };
        let mut buffer = [0; 32];
        let Some(package) = ascii(&self.text[name.from..name.to], &mut buffer) else {
            return;
        };
        if obsolete_package(package).is_some() {
            self.problem(Rule::ObsoletePackage, 0, name, name);
        }
        if package == b"underscore" {
            self.set_flag(UNDERSCORE, true);
        }
    }

    fn prose_token(&mut self, event: Event, container: usize, gap: Gap, adjacent: bool) {
        let text = self.text;
        let span = event.span;
        let prev = self.state.lint.prev;
        let opaque = self.state.lints[container].opaque;
        match event.kind {
            EventKind::Text => {
                self.acute_accents(event);
                // 640x480
                if span.to - span.from == 1
                    && matches!(at(text, span.from), 120 | 88)
                    && let Some(prev) = prev
                    && prose(prev)
                    && prev.kind == EventKind::Number
                    && prev.span.to <= span.from
                    && gap.span.from == prev.span.to
                    && !gap.newline()
                    && at(text, self.skip_blanks(span.to)).wrapping_sub(48) < 10
                    && !(adjacent
                        && prev.span.to - prev.span.from == 1
                        && at(text, prev.span.from) == 48)
                    && (self.state.lint.run_start == prev.span.from
                        || !self.before(prev.span.from).is_some_and(is_letter))
                {
                    self.problem(Rule::TimesSymbol, 0, span, span);
                }
                if adjacent
                    && let Some(prev) = prev
                    && prose(prev)
                    && prev.kind == EventKind::Operator
                    && at(text, prev.span.from) == 45
                    && prev.span.from >= 2
                    && at(text, prev.span.from - 1) == 45
                    && at(text, prev.span.from - 2) != 45
                    // The letter before -- is part of the same prose.
                    && self.state.lint.run_start + 1 < prev.span.from
                    && self.before(prev.span.from - 1).is_some_and(is_letter)
                    && self.after(span.from).is_some_and(is_letter)
                {
                    let dash = Span::new(prev.span.from - 1, prev.span.to);
                    self.problem(Rule::WordEnDash, 0, dash, dash);
                }
            }
            EventKind::Number => {}
            EventKind::Operator => self.prose_operator(event, container, gap, adjacent, opaque),
            EventKind::Punctuation => self.prose_punctuation(event, container, gap, adjacent),
            _ => {}
        }
        // Multiple spaces between words on one line.
        if !gap.newline()
            && let Some(prev) = prev
            && prev.mode == Mode::Text
            && token(prev)
            && gap.span.to - gap.span.from >= 2
        {
            self.problem(Rule::MultipleSpaces, 0, gap.span, gap.span);
        }
    }

    #[inline(never)]
    fn prose_operator(
        &mut self,
        event: Event,
        container: usize,
        gap: Gap,
        adjacent: bool,
        opaque: bool,
    ) {
        let text = self.text;
        let span = event.span;
        let prev = self.state.lint.prev;
        let character = at(text, span.from);
        match character {
            33 => self.sentence_mark(span.from, prev, adjacent),
            95 | 94 if !(opaque || character == 95 && self.flag(UNDERSCORE)) => {
                self.problem(Rule::MathModeCommand, MODE_SCRIPT, span, span);
            }
            45 => {
                let before = at(text, span.from.wrapping_sub(1));
                let after = at(text, span.to);
                let prose_before = prev.is_some_and(prose) && !gap.is_empty() && !gap.newline();
                // word - word
                if before != 45
                    && after != 45
                    && prose_before
                    && matches!(after, 32 | 9)
                    && prev.is_some_and(|prev| {
                        prev.kind != EventKind::Operator
                            // j - 1 is a variable minus something: math typed as text.
                            && !(prev.kind == EventKind::Text
                                && prev.span.to - prev.span.from == 1
                                && self.state.lint.run_start == prev.span.from)
                    })
                {
                    self.problem(Rule::SpacedHyphen, 0, span, span);
                }
                // word --- word
                if before != 45
                    && starts_with(text, span.from, b"---")
                    && at(text, span.from + 3) != 45
                    && prose_before
                    && matches!(at(text, span.from + 3), 32 | 9)
                {
                    let after = self.skip_blanks(span.from + 3);
                    if !matches!(at(text, after), 10 | 13 | u32::MAX) {
                        self.problem(
                            Rule::SpacedEmDash,
                            0,
                            Span::new(span.from, span.from + 3),
                            Span::new(gap.tail.max(gap.span.from), after),
                        );
                    }
                }
                // 10-20
                if adjacent
                    && after != 45
                    && let Some(prev) = prev
                    && prose(prev)
                    && prev.kind == EventKind::Number
                    && text[prev.span.from..prev.span.to]
                        .iter()
                        .all(|unit| unit.code().wrapping_sub(48) < 10)
                    && self.number_range_before(prev)
                {
                    let mut end = span.to;
                    while at(text, end).wrapping_sub(48) < 10 {
                        end += 1;
                    }
                    let next = at(text, end);
                    let blocked = self.after(end).is_some_and(is_word)
                        || matches!(next, 46 | 45)
                        || masked_start(next);
                    if end > span.to && !blocked {
                        self.problem(Rule::NumberRangeDash, 0, span, span);
                    }
                }
            }
            _ => {}
        }
        let _ = container;
    }

    /// Whether the digits before a hyphen may start a number range: TypeScript's
    /// `(?<![\p{L}\p{N}.\-\0])` before them.
    fn number_range_before(&self, number: Event) -> bool {
        if self.state.lint.run_start < number.span.from {
            return !self
                .before(number.span.from)
                .is_some_and(|c| is_word(c) || c == 46 || c == 45);
        }
        // The run starts with the number: what comes before is a space, the
        // start of a line or something masked.
        let start = number.span.from;
        start == 0 || matches!(at(self.text, start - 1), 32 | 9 | 10 | 13)
    }

    #[inline(never)]
    fn prose_punctuation(&mut self, event: Event, container: usize, gap: Gap, adjacent: bool) {
        let text = self.text;
        let span = event.span;
        let prev = self.state.lint.prev;
        let first = at(text, span.from);

        // A space before a comma or period.
        if matches!(first, 44 | 46)
            && !gap.is_empty()
            && !gap.newline()
            && let Some(prev) = prev
            && (prose(prev) && self.before(prev.span.to).is_some_and(is_word)
                || self.ends_inline(prev))
            && !(at(text, span.from + 1) == 46
                || self.after(span.from + 1).is_some_and(|c| {
                    char::from_u32(c).is_some_and(char::is_numeric)
                        // the .tex files: an extension, not a period.
                        || (first == 46 && is_letter(c))
                }))
        {
            self.problem(Rule::SpaceBeforePunctuation, 0, gap.span, gap.span);
        }

        // Abbreviations and sentences.
        if first == 46 && span.to - span.from == 1 {
            self.abbreviation(span, prev, adjacent);
        }
        if matches!(first, 46 | 63) {
            self.sentence_mark(span.from, prev, adjacent);
        }

        // Character by character: quotes, ellipses, parentheses and ties.
        let mut offset = span.from;
        while offset < span.to {
            let c = at(text, offset);
            match c {
                34 => self.double_quote(event, offset, gap),
                39 | 96 => {
                    let mut end = offset;
                    while at(text, end) == c {
                        end += 1;
                    }
                    let end = end.min(span.to);
                    self.quote_run(event, offset, end, c, gap);
                    offset = end;
                    continue;
                }
                40 => {
                    let scope = self.paren_scope(container);
                    let lint = &mut self.state.lints[scope];
                    if lint.parens == 0 {
                        lint.paren_from = offset;
                    }
                    lint.parens = lint.parens.saturating_add(1);
                    // word(
                    if offset == span.from
                        && adjacent
                        && prev.is_some_and(|prev| prose(prev) && prev.kind == EventKind::Text)
                    {
                        let at = Span::new(offset, offset + 1);
                        self.problem(Rule::ParenthesisSpacing, PAREN_SPACE_BEFORE, at, at);
                    }
                    if matches!(at(text, offset + 1), 32 | 9) && offset + 1 == span.to {
                        let end = self.skip_blanks(offset + 1);
                        if !matches!(at(text, end), 10 | 13 | u32::MAX | 37) {
                            self.problem(
                                Rule::ParenthesisSpacing,
                                PAREN_NO_SPACE_INSIDE,
                                Span::new(offset + 1, end),
                                Span::new(offset + 1, end),
                            );
                        }
                    }
                }
                41 => {
                    self.closing_parenthesis(event, offset, container, gap);
                    if offset == span.from
                        && !gap.is_empty()
                        && !gap.newline()
                        && prev.is_some_and(prose)
                    {
                        self.problem(
                            Rule::ParenthesisSpacing,
                            PAREN_NO_SPACE_INSIDE,
                            gap.span,
                            gap.span,
                        );
                    }
                    if offset + 1 == span.to && self.after(span.to).is_some_and(is_letter) {
                        let at = Span::new(offset, offset + 1);
                        self.problem(Rule::ParenthesisSpacing, PAREN_SPACE_AFTER, at, at);
                    }
                }
                180 => {}
                _ => {}
            }
            offset += 1;
        }

        // Punctuation before a closing quote, logical style.
        for offset in span.from..span.to.saturating_sub(2) {
            if matches!(at(text, offset), 46 | 44)
                && starts_with(text, offset + 1, b"''")
                && !(offset + 3 < span.to && at(text, offset + 3) == 39)
            {
                let at = Span::new(offset, offset + 1);
                self.problem(
                    Rule::QuotePunctuation,
                    0,
                    at,
                    Span::new(offset + 1, offset + 3),
                );
            }
        }
    }

    /// A period, ! or ? after a capital letter, as in "NASA. Then": TeX
    /// takes it for an abbreviation's and spaces it as within a sentence.
    /// Closing quotes and parentheses after the mark don't change that.
    fn sentence_mark(&mut self, mark: usize, prev: Option<Event>, adjacent: bool) {
        let text = self.text;
        if !adjacent || self.flag(FRENCH_SPACING) {
            return;
        }
        let Some(prev) = prev else { return };
        if !prose(prev) || prev.kind != EventKind::Text {
            return;
        }
        let capitals = if at(text, mark) == 46 { 2 } else { 1 };
        let to = prev.span.to;
        let upper = (1..=capitals)
            .all(|back| to >= prev.span.from + back && at(text, to - back).wrapping_sub(65) < 26);
        let mut after = mark + 1;
        while matches!(at(text, after), 41 | 39) {
            after += 1;
        }
        if upper && matches!(at(text, after), 32 | 9 | 10 | 13) {
            self.state.lint.sentence = Some(mark);
            self.state.lint.pending = true;
        }
    }

    fn closing_parenthesis(&mut self, event: Event, offset: usize, container: usize, gap: Gap) {
        let text = self.text;
        let scope = self.paren_scope(container);
        let lint = &mut self.state.lints[scope];
        if lint.parens > 0 {
            lint.parens -= 1;
            return;
        }
        // An interval such as [0, 1) in an optional group that isn't an argument.
        if self.state.frames[container].kind == FrameKind::Optional
            && !self.state.lints[container].argument
        {
            return;
        }
        // Smileys :) ;) :-)
        if offset > 0 && matches!(at(text, offset - 1), 58 | 59 | 45 | 61 | 94) {
            return;
        }
        // List markers: 1) a) iv) at the start of a word.
        let run_start = if offset == event.span.from && gap.is_empty() {
            self.state.lint.run_start
        } else if offset == event.span.from {
            offset
        } else {
            event.span.from
        };
        let mut start = offset;
        while start > run_start
            && (at(text, start - 1) as u8 as char).is_ascii_alphanumeric()
            && at(text, start - 1) < 128
        {
            start -= 1;
        }
        let marker = start < offset
            && offset - start <= 3
            && list_marker(&text[start..offset])
            && (start == run_start || matches!(at(text, start - 1), 40 | 91));
        if marker {
            return;
        }
        let at = Span::new(offset, offset + 1);
        self.problem(Rule::UnmatchedParenthesis, PAREN_UNOPENED, at, at);
    }

    /// `"text"`: TypeScript's
    /// `(?<=^|[\s([\0])"(?=[^\s"\0])[^"\n\0]*?[^\s"\0]"(?=$|[\s.,;:!?)\]\0])`.
    fn double_quote(&mut self, event: Event, offset: usize, gap: Gap) {
        let text = self.text;
        if let Some(open) = self.state.lint.double_quote.take() {
            let before_ok = if offset == event.span.from {
                gap.is_empty()
            } else {
                !self.before(offset).is_some_and(is_js_space) && at(text, offset - 1) != 34
            };
            let next = at(text, offset + 1);
            let after_ok = matches!(next, 32 | 9 | 10 | 13 | u32::MAX)
                || self.after(offset + 1).is_some_and(is_js_space)
                || matches!(next, 46 | 44 | 59 | 58 | 33 | 63 | 41 | 93)
                || masked_start(next);
            if before_ok && after_ok && open + 1 < offset {
                let span = Span::new(open, offset + 1);
                self.problem(Rule::StraightDoubleQuotes, 0, span, span);
                return;
            }
        }
        // ``text": closed with a straight quote.
        let closing = if offset == event.span.from {
            gap.is_empty() && self.state.lint.prev.is_some_and(prose)
        } else {
            at(text, offset - 1) != 34
        } && !self.before(offset).is_some_and(is_js_space);
        let next = at(text, offset + 1);
        let ends = matches!(next, 32 | 9 | 10 | 13 | u32::MAX)
            || matches!(next, 46 | 44 | 59 | 58 | 33 | 63 | 41 | 93)
            || masked_start(next);
        if closing && ends && self.state.lint.curly.take().is_some() {
            let span = Span::new(offset, offset + 1);
            self.problem(Rule::StraightDoubleQuotes, QUOTES_CLOSE, span, span);
            return;
        }
        if self.opening_context(event, offset, gap) {
            let next = at(text, offset + 1);
            let after_ok = !matches!(next, 32 | 9 | 10 | 13 | u32::MAX | 34)
                && !self.after(offset + 1).is_some_and(is_js_space)
                && !masked_start(next);
            if after_ok {
                self.state.lint.double_quote = Some(offset);
            }
        }
    }

    /// Whether a quote at `offset` is preceded by the start of a line, a
    /// space, `(`, `[` or something masked.
    fn opening_context(&self, event: Event, offset: usize, gap: Gap) -> bool {
        if offset > event.span.from {
            return matches!(at(self.text, offset - 1), 40 | 91);
        }
        match self.state.lint.prev {
            None => true,
            Some(_) if !gap.is_empty() => true,
            Some(prev) if !prose(prev) => true,
            Some(prev) => self
                .before(prev.span.to)
                .is_some_and(|c| is_js_space(c) || c == 40 || c == 91),
        }
    }

    fn quote_run(&mut self, event: Event, from: usize, to: usize, quote: u32, gap: Gap) {
        let text = self.text;
        let length = to - from;
        let next = at(text, to);
        // ``` and '''
        if length == 3 {
            let span = Span::new(from, to);
            self.problem(Rule::ThreeQuotes, u8::from(quote == 39), span, span);
        }
        // `', '`, '" and `" (babel uses "' and "` for German quotes)
        if (quote == 96 && matches!(next, 39 | 34)) || (quote == 39 && matches!(next, 96 | 34)) {
            let mut end = to;
            while matches!(at(text, end), 39 | 96 | 34) {
                end += 1;
            }
            let span = Span::new(from, end.min(event.span.to));
            self.problem(Rule::MixedQuotes, 0, span, span);
        }
        if quote == 96 {
            // word` → word'
            let after_word = if from == event.span.from {
                gap.is_empty()
                    && self
                        .state
                        .lint
                        .prev
                        .is_some_and(|prev| prose(prev) && prev.kind == EventKind::Text)
                    && self.before(from).is_some_and(is_letter)
            } else {
                false
            };
            let closes = matches!(
                next,
                32 | 9 | 10 | 13 | 46 | 44 | 59 | 58 | 33 | 63 | 41 | 125
            ) || next == u32::MAX;
            if after_word && length <= 2 && closes {
                let span = Span::new(from, to);
                self.problem(Rule::ClosingQuote, 0, span, span);
            }
            // `` opening a quotation, which '' or " closes.
            if length == 2
                && self.opening_context(event, from, gap)
                && !matches!(next, 32 | 9 | 10 | 13 | u32::MAX)
            {
                self.state.lint.curly = Some(from);
            }
            self.state.lint.single_quote = None;
            return;
        }
        // "text'': opened with a straight quote.
        let closes_word = (from > event.span.from || gap.is_empty())
            && self
                .before(from)
                .is_some_and(|c| is_word(c) || matches!(c, 46 | 44 | 33 | 63));
        let ends = matches!(next, 32 | 9 | 10 | 13 | u32::MAX)
            || matches!(next, 46 | 44 | 59 | 58 | 33 | 63 | 41 | 93)
            || masked_start(next);
        if length == 2 && closes_word && ends {
            self.state.lint.curly = None;
            if let Some(open) = self.state.lint.double_quote.take() {
                let span = Span::new(open, open + 1);
                self.problem(Rule::StraightDoubleQuotes, QUOTES_OPEN, span, span);
                self.state.lint.single_quote = None;
                return;
            }
        }
        // 'text' and ''text'': TypeScript's
        // `(?<=^|[\s([\0])('{1,2})(?=\p{L})[^'\n\0]*?[\p{L}\p{N}.,!?]\1(?=$|[\s.,;:!?)\]\0])`.
        if let Some((open, size)) = self.state.lint.single_quote.take() {
            let before_ok = if from == event.span.from {
                gap.is_empty()
            } else {
                true
            } && self
                .before(from)
                .is_some_and(|c| is_word(c) || matches!(c, 46 | 44 | 33 | 63));
            let after_ok = matches!(next, 32 | 9 | 10 | 13 | u32::MAX)
                || self.after(to).is_some_and(is_js_space)
                || matches!(next, 46 | 44 | 59 | 58 | 33 | 63 | 41 | 93)
                || masked_start(next);
            if before_ok && after_ok && usize::from(size) == length {
                let span = Span::new(open, open + usize::from(size));
                self.problem(Rule::OpeningQuote, 0, span, span);
                return;
            }
        }
        if length <= 2
            && self.opening_context(event, from, gap)
            && self.after(to).is_some_and(is_letter)
        {
            self.state.lint.single_quote = Some((from, length as u8));
        }
    }

    #[inline(never)]
    fn abbreviation(&mut self, dot: Span, prev: Option<Event>, adjacent: bool) {
        let text = self.text;
        let Some(prev) = prev else { return };
        if !adjacent || !prose(prev) || prev.kind != EventKind::Text || self.flag(FRENCH_SPACING) {
            return;
        }
        // The letters and periods before the period, as one word: e.g, cf.
        let run_start = self.state.lint.run_start;
        let mut start = dot.from;
        while start > run_start
            && dot.from - start < 8
            && matches!(at(text, start - 1), 46 | 65..=90 | 97..=122)
        {
            start -= 1;
        }
        // TypeScript's `(?<![\p{L}\p{N}.])` before it.
        if start > run_start && self.before(start).is_some_and(is_word) {
            return;
        }
        let mut buffer = [0; 32];
        let word = ascii(&text[start..dot.from], &mut buffer).unwrap_or_default();
        let kind = match word {
            b"e.g" | b"i.e" | b"cf" | b"vs" | b"viz" | b"resp" | b"Proc" => 0,
            b"etc" | b"i.i.d" | b"w.r.t" | b"a.k.a" | b"approx" | b"w.l.o.g" | b"incl" | b"esp" => {
                1
            }
            b"Mr" | b"Mrs" | b"Ms" | b"Dr" | b"Prof" => 2,
            b"Fig" | b"Figs" | b"fig" | b"figs" | b"Eq" | b"Eqs" | b"eq" | b"eqs" | b"Sec"
            | b"Secs" | b"Sect" | b"sec" | b"Tab" | b"Tabs" | b"Thm" | b"Thms" | b"Lem"
            | b"Prop" | b"Cor" | b"Def" | b"Defn" | b"Ch" | b"Chap" | b"App" | b"Alg" | b"Ref"
            | b"Refs" | b"No" | b"Vol" => 3,
            b"al" => {
                // "et al."
                if let Some(last) = self.state.lint.last_run
                    && start == run_start
                    && last.to + 1 == run_start
                    && at(text, last.to) == 32
                    && last.to >= last.from + 2
                    && starts_with(text, last.to - 2, b"et")
                    && (last.to - 2 == last.from
                        || !self
                            .before(last.to - 2)
                            .is_some_and(|c| is_word(c) || c == 46))
                {
                    start = last.to - 2;
                    1
                } else {
                    return;
                }
            }
            _ => return,
        };
        self.state.lint.abbreviation = Some((Span::new(start, dot.to), kind));
        self.state.lint.pending = true;
    }

    /// TypeScript's `[ \t]+~|~[ \t]+`, leftmost first and without overlaps:
    /// the spaces after a ~ that ends the previous token, then the spaces
    /// before a ~ that starts this one.
    #[inline(never)]
    fn tie_spaces(&mut self, event: Event, gap: Gap, prev: Option<Event>) {
        let text = self.text;
        let mut before = true;
        if let Some(prev) = prev
            && prose(prev)
            && prev.kind == EventKind::Punctuation
            && at(text, prev.span.to - 1) == 126
            && self.state.lint.tie != Some(prev.span.to - 1)
            && gap.head > gap.span.from
        {
            let span = Span::new(gap.span.from, gap.head);
            self.problem(Rule::SpaceAroundTie, 0, span, span);
            // Without a line break, those were all the spaces.
            before = gap.head < gap.span.to;
        }
        self.state.lint.tie = None;
        if before && at(text, event.span.from) == 126 && gap.tail < event.span.from {
            let span = Span::new(gap.tail.max(gap.span.from), event.span.from);
            self.problem(Rule::SpaceAroundTie, 0, span, span);
            self.state.lint.tie = Some(event.span.from);
        }
    }

    #[inline(never)]
    fn math_token(&mut self, event: Event, adjacent: bool) {
        let text = self.text;
        let span = event.span;
        let prev = self.state.lint.prev;
        let script = adjacent
            && prev.is_some_and(|prev| {
                prev.kind == EventKind::Operator
                    && prev.mode == Mode::Math
                    && matches!(at(text, prev.span.from), 94 | 95)
            });
        match event.kind {
            EventKind::Number if script && span.to - span.from >= 2 => {
                let operator = prev.unwrap().span;
                let span = Span::new(operator.from, span.to);
                self.problem(Rule::ScriptBraces, SCRIPT_DIGITS, span, span);
            }
            EventKind::Punctuation if script && at(text, span.from) == 40 => {
                let operator = prev.unwrap().span;
                let span = Span::new(operator.from, span.from + 1);
                self.problem(Rule::ScriptBraces, SCRIPT_PARENTHESIS, span, span);
            }
            EventKind::Text if script => {
                let mut end = span.from;
                while end < span.to
                    && (at(text, end) as u8).is_ascii_alphabetic()
                    && at(text, end) < 128
                {
                    end += 1;
                }
                if end - span.from >= 2 {
                    let operator = prev.unwrap().span;
                    self.problem(
                        Rule::ScriptLetters,
                        0,
                        Span::new(operator.from, end),
                        Span::new(span.from, end),
                    );
                }
            }
            EventKind::Operator if matches!(at(text, span.from), 94 | 95) => {
                if let Some(prev) = prev
                    && prev.mode == Mode::Math
                    && (adjacent
                        || !self.text[prev.span.to..span.from]
                            .iter()
                            .any(|u| matches!(u.code(), 10 | 13)))
                {
                    let closing = match prev.kind {
                        EventKind::Punctuation => matches!(at(text, prev.span.to - 1), 41 | 93),
                        EventKind::Escape => starts_with(text, prev.span.from, b"\\}"),
                        _ => false,
                    };
                    if closing {
                        let at = Span::new(prev.span.to - 1, prev.span.to);
                        self.problem(Rule::DelimiterScript, 0, at, at);
                    }
                }
            }
            EventKind::Operator
                if at(text, span.from) == 45
                    && adjacent
                    && prev.is_some_and(|prev| {
                        prev.kind == EventKind::Operator
                            && prev.mode == Mode::Math
                            && at(text, prev.span.from) == 45
                    })
                    && (span.from < 2 || at(text, span.from - 2) != 45)
                    && at(text, span.to) != 45 =>
            {
                let dash = Span::new(span.from - 1, span.to);
                self.problem(Rule::MathDoubleDash, 0, dash, dash);
            }
            EventKind::Punctuation
                if matches!(at(text, span.to - 1), 46 | 44 | 59)
                    && matches!(at(text, span.to), 36 | 92) =>
            {
                // Punctuation at the end of inline math: checked when it closes.
            }
            _ => {}
        }
    }

    /// \ldots between operators, \cdots between commas, and ... in math.
    #[inline(never)]
    fn math_dots(&mut self, event: Event) {
        let text = self.text;
        let span = event.span;
        match event.kind {
            EventKind::Operator => {
                let class = match at(text, span.from) {
                    43 | 45 | 61 | 60 | 62 => MathClass::Binary,
                    _ => MathClass::Other,
                };
                self.math_item(Some(class), None);
            }
            EventKind::Punctuation => {
                // A run such as ",...," holds several items.
                let mut offset = span.from;
                while offset < span.to {
                    let c = at(text, offset);
                    let mut end = offset + 1;
                    while end < span.to && at(text, end) == c {
                        end += 1;
                    }
                    if c == 46 && end - offset == 3 {
                        self.math_item(None, Some((Span::new(offset, end), 2)));
                    } else if matches!(c, 44 | 59) {
                        self.math_item(Some(MathClass::Comma), None);
                    } else {
                        self.math_item(Some(MathClass::Other), None);
                    }
                    offset = end;
                }
            }
            EventKind::Command => {
                let mut buffer = [0; 32];
                let name = self.command_name(span, &mut buffer);
                let info = commands::info(name);
                if info.has(commands::BINARY) {
                    self.math_item(Some(MathClass::Binary), None);
                } else if info.has(commands::DOTS) {
                    let what = u8::from(name == b"cdots");
                    self.math_item(None, Some((span, what)));
                } else if !info.has(commands::SPACING) {
                    self.math_item(Some(MathClass::Other), None);
                }
            }
            EventKind::Escape => {
                if !matches!(at(text, span.from + 1), 44 | 58 | 59 | 33 | 32) {
                    self.math_item(Some(MathClass::Other), None);
                }
            }
            EventKind::GroupStart { .. } | EventKind::GroupEnd { .. } | EventKind::Comment => {}
            _ => self.math_item(Some(MathClass::Other), None),
        }
    }

    /// One item of math for the dots: a class of symbol, or dots, which wait
    /// for the next item. `what` is 0 for \ldots, 1 for \cdots, 2 for ...
    fn math_item(&mut self, class: Option<MathClass>, dots: Option<(Span, u8)>) {
        if let Some((pending, kind)) = self.state.lint.dots.take() {
            let front = kind >> 4;
            let what = kind & 15;
            let back = class.map_or(2, |class| class as u8);
            let variant = match (front, back, what) {
                (0, 0, 0) => Some(MATH_DOTS_TO_CDOTS),
                (1, 1, 1) => Some(MATH_DOTS_TO_LDOTS),
                (0, 0, 2) => Some(MATH_DOTS_PERIODS),
                (1, 1, 2) => Some(MATH_DOTS_PERIODS | (1 << 4)),
                (_, _, 2) => Some(MATH_DOTS_PERIODS | (2 << 4)),
                _ => None,
            };
            if let Some(variant) = variant {
                self.problem(Rule::MathDots, variant, pending, pending);
            }
        }
        if let Some((span, what)) = dots {
            let front = self.state.lint.math_class.map_or(2, |state| state.0 as u8);
            self.state.lint.dots = Some((span, (front << 4) | what));
            self.state.lint.math_class = Some(MathClassState(MathClass::Other));
        } else if let Some(class) = class {
            self.state.lint.math_class = Some(MathClassState(class));
        }
    }

    #[inline(never)]
    fn lint_group_start(&mut self, event: Event, optional: bool, argument: bool) {
        // \usepackage[options]{…}: read the names in the braces.
        if let Some(mut packages) = self.state.lint.packages
            && !packages.reading
            && !optional
        {
            if argument {
                packages.reading = true;
                packages.open = event.span.from;
                self.state.lint.packages = Some(packages);
            } else {
                self.state.lint.packages = None;
            }
        }
    }

    #[inline(never)]
    fn lint_group_end(&mut self, event: Event, optional: bool) {
        let text = self.text;
        if let Some(mut packages) = self.state.lint.packages
            && packages.reading
            && !optional
        {
            self.flush_package(&mut packages);
            self.state.lint.packages = None;
        }
        let frames = &self.state.frames;
        let index = if optional {
            (frames.last().map(|frame| frame.kind) == Some(FrameKind::Optional))
                .then_some(frames.len() - 1)
        } else {
            frames
                .iter()
                .rposition(|frame| frame.kind == FrameKind::Group)
        };
        let Some(index) = index else {
            return;
        };
        let frame = frames[index];
        let lint = self.state.lints[index];
        if frame.mode == Mode::Text && !lint.transparent {
            self.close_scope(index);
        } else {
            self.missing_argument(index);
        }
        // {\em word} needs \/ before the }.
        if !optional
            && frame.mode == Mode::Text
            && !lint.argument
            && lint.entry == Shape::Upright
            && lint.switched
            && lint.italic == Shape::Italic
            && !lint.opaque
            && let Some(prev) = self.state.lint.prev
            && prev.span.to == event.span.from
            && prose(prev)
            && matches!(prev.kind, EventKind::Text | EventKind::Number)
            && self.before(prev.span.to).is_some_and(is_word)
        {
            let mut next = event.span.to;
            while at(text, next) == 125 {
                next += 1;
            }
            let c = at(text, next);
            if !matches!(c, 46 | 44 | 92 | 36 | 37 | 123 | 91 | 93 | u32::MAX) {
                self.problem(Rule::MissingItalicCorrection, 0, event.span, event.span);
            }
        }
    }

    #[inline(never)]
    fn lint_math_start(&mut self, event: Event, delimiter: Delimiter, pushed: bool) {
        if !pushed {
            return;
        }
        let top = self.state.frames.len() - 1;
        if event.mode == Mode::Code {
            // A table whose column types are math, such as >{$}c<{$}.
            if let Some(environment) = self.state.frames[..top]
                .iter()
                .rposition(|frame| matches!(frame.kind, FrameKind::Environment { .. }))
                && self.state.frames[environment + 1..top]
                    .iter()
                    .all(|frame| matches!(frame.kind, FrameKind::Group | FrameKind::Optional))
                && let FrameKind::Environment { name, .. } = self.state.frames[environment].kind
            {
                let mut buffer = [0; 32];
                if ascii(&self.text[name.from..name.to], &mut buffer).is_some_and(table_environment)
                {
                    self.state.lints[environment].opaque = true;
                }
            }
            return;
        }
        self.state.lint.math_class = None;
        match delimiter {
            Delimiter::DoubleDollar => self.state.lint.double_dollar = Some(event.span),
            Delimiter::Dollar => self.state.lint.dollar = Some(event.span),
            _ => {}
        }
    }

    #[inline(never)]
    fn lint_math_end(&mut self, event: Event, delimiter: Delimiter) {
        let text = self.text;
        let top = self.state.frames.last().copied();
        let closes = top.is_some_and(|frame| frame.kind == FrameKind::Math(delimiter));
        if !closes || event.mode == Mode::Code || event.span.from == event.span.to {
            return;
        }
        // Pending dots end at the end of math.
        if let Some((dots, kind)) = self.state.lint.dots.take()
            && kind & 15 == 2
        {
            self.problem(Rule::MathDots, MATH_DOTS_PERIODS | (2 << 4), dots, dots);
        }
        match delimiter {
            Delimiter::DoubleDollar => {
                if let Some(open) = self.state.lint.double_dollar.take() {
                    self.problem(Rule::DisplayMathDollars, 0, open, event.span);
                }
            }
            Delimiter::Dollar => {
                if let Some(open) = self.state.lint.dollar.take() {
                    self.problem(Rule::InlineMathDollars, 0, open, event.span);
                }
            }
            _ => {}
        }
        if matches!(delimiter, Delimiter::Dollar | Delimiter::Parenthesis) {
            // $x,$ → $x$,
            if let Some(prev) = self.state.lint.prev
                && prev.span.to == event.span.from
                && prev.kind == EventKind::Punctuation
                && prev.mode == Mode::Math
                && matches!(at(text, prev.span.to - 1), 46 | 44 | 59)
                && !starts_with(text, prev.span.to.saturating_sub(3), b"...")
            {
                let at = Span::new(prev.span.to - 1, prev.span.to);
                self.problem(Rule::MathPunctuation, PUNCTUATION_INLINE, at, event.span);
            }
        } else {
            self.state.lint.display_end = Some(event.span);
            self.state.lint.pending = true;
        }
    }

    #[inline(never)]
    fn lint_environment_start(&mut self, event: Event, kind: EnvironmentKind) {
        let text = self.text;
        let Some(name) = environment_name(text, event.span) else {
            return;
        };
        let mut buffer = [0; 32];
        let name_text = ascii(&text[name.from..name.to], &mut buffer).unwrap_or_default();
        let top = self.state.frames.len() - 1;
        if event.mode != Mode::Code && matches!(name_text, b"eqnarray" | b"eqnarray*") {
            self.problem(Rule::Eqnarray, 0, name, name);
        }
        let lint = &mut self.state.lints[top];
        lint.owner = Owner::Inherit;
        lint.italic = match name_text {
            b"itshape" | b"it" | b"sl" | b"slshape" => Shape::Italic,
            b"em" => lint.italic.toggle(),
            b"upshape" | b"normalfont" => Shape::Upright,
            name if upright_environment(name) || kind == EnvironmentKind::Math => lint.italic,
            _ => Shape::Unknown,
        };
        lint.switched = false;
        // An unknown environment may hold math, as tikzcd and mathpar do.
        if kind == EnvironmentKind::Text
            && !upright_environment(name_text)
            && !theorem_environment(name_text)
        {
            lint.opaque = true;
        }
        lint.entry = lint.italic;
    }

    #[inline(never)]
    fn lint_environment_end(&mut self, event: Event) {
        let text = self.text;
        let Some(name) = environment_name(text, event.span) else {
            return;
        };
        let mut buffer = [0; 32];
        let name_text = ascii(&text[name.from..name.to], &mut buffer).unwrap_or_default();
        if let Some(index) = self
            .state
            .frames
            .iter()
            .rposition(|frame| matches!(frame.kind, FrameKind::Environment { name: open, .. } if text[open.from..open.to] == text[name.from..name.to]))
        {
            if self.state.frames[index].mode == Mode::Text {
                self.close_scope(index);
            } else {
                self.missing_argument(index);
            }
        }
        if name_text == b"document" {
            self.set_flag(AFTER_DOCUMENT, true);
        }
        let dropping = dropping_environment(name_text);
        if dropping || name_text == b"document" {
            let from = self.skip_blanks(event.span.to);
            if !matches!(at(text, from), 10 | 13 | 37 | u32::MAX) {
                let mut to = from;
                while !matches!(at(text, to), 10 | 13 | u32::MAX) {
                    to += 1;
                }
                let span = crate::scanner::trim(text, Span::new(from, to));
                let variant = if dropping {
                    IGNORED_LINE
                } else {
                    IGNORED_DOCUMENT
                };
                self.problem(Rule::IgnoredText, variant, span, event.span);
            }
        }
        if event.mode != Mode::Code && display_environment(name_text) {
            self.state.lint.display_end = Some(event.span);
            self.state.lint.pending = true;
        }
    }

    #[inline(never)]
    fn lint_verbatim(&mut self, event: Event) {
        let text = self.text;
        let span = event.span;
        let in_verbatim = starts_with(text, span.from, b"\\verb")
            || matches!(self.state.frames.last().map(|frame| frame.kind), Some(FrameKind::Environment { name, kind: EnvironmentKind::Verbatim }) if matches!(&text[name.from..name.to], name if starts_with(name, 0, b"verbatim")));
        if !in_verbatim {
            return;
        }
        let mut offset = span.from;
        while offset < span.to {
            if at(text, offset) == 9 {
                let mut end = offset;
                while at(text, end) == 9 && end < span.to {
                    end += 1;
                }
                let tabs = Span::new(offset, end);
                self.problem(Rule::VerbatimTab, 0, tabs, tabs);
                offset = end;
            } else {
                offset += 1;
            }
        }
    }
}

/// The name in `\begin{name}` or `\end{name}`, without spaces around it.
pub(crate) fn environment_name<U: Unit>(text: &[U], directive: Span) -> Option<Span> {
    let open = (directive.from..directive.to).find(|&offset| at(text, offset) == 123)?;
    let close = directive.to.checked_sub(1)?;
    (at(text, close) == 125).then(|| crate::scanner::trim(text, Span::new(open + 1, close)))
}

/// Theorem-like environments: text, often set in italics.
fn theorem_environment(name: &[u8]) -> bool {
    let name = name.strip_suffix(b"*").unwrap_or(name);
    matches!(
        name,
        b"theorem"
            | b"lemma"
            | b"proposition"
            | b"corollary"
            | b"definition"
            | b"remark"
            | b"example"
            | b"claim"
            | b"conjecture"
            | b"note"
            | b"observation"
            | b"assumption"
            | b"fact"
            | b"notation"
            | b"exercise"
            | b"problem"
            | b"solution"
            | b"question"
            | b"answer"
            | b"hypothesis"
            | b"thm"
            | b"lem"
            | b"prop"
            | b"cor"
            | b"defn"
            | b"rem"
            | b"exmp"
    )
}

impl<U: Unit> Scanner<'_, U> {
    /// Whether the text is expl3 code or comes after \end{document}, where
    /// no rule reports anything.
    pub(super) fn lint_off(&self) -> bool {
        self.state.lint.flags & (EXPL | AFTER_DOCUMENT) != 0
    }
}

/// What can number a list item before a parenthesis: 1, 12, a, B, iv.
fn list_marker<U: Unit>(marker: &[U]) -> bool {
    let all = |test: fn(u32) -> bool| marker.iter().all(|unit| test(unit.code()));
    marker.len() == 1
        || all(|c| c.wrapping_sub(48) < 10)
        || all(|c| matches!(c, 105 | 118 | 120))
        || all(|c| matches!(c, 73 | 86 | 88))
}

/// Commands that cite or refer, which a tie keeps with the word before.
fn reference_command<U: Unit>(name: &[U]) -> bool {
    let mut buffer = [0; 32];
    let Some(name) = ascii(name, &mut buffer) else {
        return false;
    };
    matches!(
        name,
        b"ref"
            | b"eqref"
            | b"pageref"
            | b"vref"
            | b"cref"
            | b"Cref"
            | b"autoref"
            | b"cite"
            | b"citep"
            | b"citet"
            | b"parencite"
            | b"citealp"
            | b"citealt"
    )
}

/// A macro definition being read: \newcommand{\name}[args]{body} or
/// \def\name{body}. A macro without parameters whose body is plain text
/// prints that text, and like \LaTeX swallows the space after it.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) struct Defining {
    /// The name, hashed; 0 until it is read.
    name: u32,
    stage: Stage,
    /// The body so far is plain text.
    plain: bool,
    /// The body so far ends with a letter, digit or punctuation.
    text_end: bool,
    /// How many frames are open while in the body.
    depth: usize,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Stage {
    Name,
    Parameters,
    Body,
}

/// FNV-1a: how definitions are remembered.
fn name_hash(name: &[u8]) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for &byte in name {
        hash ^= u32::from(byte);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash.max(1)
}

impl<U: Unit> Scanner<'_, U> {
    /// Follows a definition. Returns whether the command was its name, so it
    /// isn't checked as a use.
    fn define_command(&mut self, name: &[u8], info: commands::Info, mode: Mode) -> bool {
        let Some(mut defining) = self.state.lint.defining else {
            if mode != Mode::Code && info.has(commands::DEFINE) {
                self.state.lint.defining = Some(Defining {
                    name: 0,
                    stage: Stage::Name,
                    plain: true,
                    text_end: false,
                    depth: 0,
                });
            }
            return false;
        };
        match defining.stage {
            Stage::Name => {
                defining.name = name_hash(name);
                defining.stage = Stage::Parameters;
                self.state.lint.defining = Some(defining);
                return true;
            }
            Stage::Parameters => {
                self.state.lint.defining = None;
            }
            Stage::Body => {
                if name == b"xspace" || !(info.owner.styled() || info.has(commands::SPACE_EATER)) {
                    defining.plain = false;
                }
                defining.text_end = false;
                self.state.lint.defining = Some(defining);
            }
        }
        false
    }

    /// Follows the other events of a definition.
    fn define_event(&mut self, event: Event) {
        let Some(mut defining) = self.state.lint.defining else {
            return;
        };
        let text = self.text;
        let frames = self.state.frames.len();
        match (defining.stage, event.kind) {
            (_, EventKind::Comment) => return,
            (
                Stage::Name,
                EventKind::GroupStart {
                    optional: false, ..
                },
            ) => return,
            (Stage::Name, EventKind::GroupEnd { .. }) => return,
            (Stage::Parameters, EventKind::GroupEnd { optional: false }) => return,
            (Stage::Parameters, EventKind::GroupStart { optional: true, .. })
            | (Stage::Parameters, EventKind::GroupEnd { optional: true })
            | (Stage::Parameters, EventKind::Text | EventKind::Number | EventKind::Punctuation) => {
                // [1] or #1: it takes arguments.
                defining.plain = false;
            }
            (
                Stage::Parameters,
                EventKind::GroupStart {
                    optional: false, ..
                },
            ) => {
                defining.stage = Stage::Body;
                defining.depth = frames;
            }
            (Stage::Body, EventKind::GroupEnd { optional: false }) if frames == defining.depth => {
                if defining.plain && defining.text_end && defining.name != 0 {
                    let macros = Arc::make_mut(&mut self.state.macros);
                    if let Err(index) = macros.binary_search(&defining.name) {
                        macros.insert(index, defining.name);
                    }
                }
                self.state.lint.defining = None;
                return;
            }
            (Stage::Body, EventKind::GroupStart { .. } | EventKind::GroupEnd { .. }) => {}
            (Stage::Body, EventKind::Text | EventKind::Number | EventKind::Punctuation) => {
                let last = U::bmp_before(text, event.span.to);
                defining.text_end = last.is_some_and(|c| is_word(c) || matches!(c, 46 | 41 | 39));
                if text[event.span.from..event.span.to]
                    .iter()
                    .any(|unit| matches!(unit.code(), 35 | 126))
                {
                    defining.plain = false;
                }
            }
            (Stage::Body, EventKind::Escape) => {
                // \% prints text; \  and \, are spaces.
                defining.text_end =
                    !matches!(at(text, event.span.from + 1), 32 | 44 | 59 | 58 | 33 | 47);
            }
            (Stage::Body, _) => {
                defining.plain = false;
                defining.text_end = false;
            }
            _ => {
                self.state.lint.defining = None;
                return;
            }
        }
        self.state.lint.defining = Some(defining);
    }

    fn defines_text(&self, name: &[u8]) -> bool {
        !self.state.macros.is_empty() && self.state.macros.binary_search(&name_hash(name)).is_ok()
    }
}
