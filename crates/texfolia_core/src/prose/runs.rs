use alloc::{string::String, vec::Vec};

use super::{Context, Role};
use crate::{Span, Unit};

/// A stretch of prose, such as a paragraph, as one line of plain text without
/// markup. Offsets into `text` count the document's units.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Run {
    pub text: String,
    pub role: Role,
    /// It may start in lowercase: it is a list item or a table cell, or goes
    /// on after a footnote or an environment.
    pub continued: bool,
    pub segments: Vec<Segment>,
    /// The parts of `text` that stand for what it can't show: math (`X`),
    /// citations (`[1]`) and references (`1`).
    pub placeholders: Vec<Span>,
}

/// Where a part of a run's text comes from.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Segment {
    /// Where it starts in the text. It ends where the next one starts.
    pub text: usize,
    pub source: Span,
    /// The source as it is, rather than something that stands for it.
    pub exact: bool,
}

impl Run {
    /// The source of a range of the text. A range inside a segment that isn't
    /// exact, such as a decoded word or a placeholder, grows to all of it.
    pub fn source(&self, range: Span) -> Span {
        let from = self.locate(range.from, false);
        let to = if range.to > range.from {
            self.locate(range.to, true)
        } else {
            from
        };
        Span::new(from, to.max(from))
    }

    fn locate(&self, offset: usize, end: bool) -> usize {
        // An end offset between two segments belongs to the first.
        let after = self
            .segments
            .partition_point(|segment| segment.text < offset || (!end && segment.text == offset));
        let Some(segment) = self.segments.get(after.saturating_sub(1)) else {
            return 0;
        };
        let source = segment.source;
        if segment.exact {
            (source.from + offset.saturating_sub(segment.text)).min(source.to)
        } else if end {
            source.to
        } else {
            source.from
        }
    }

    /// The source the run covers.
    pub fn span(&self) -> Span {
        match (self.segments.first(), self.segments.last()) {
            (Some(first), Some(last)) => Span::new(first.source.from, last.source.to),
            _ => Span::default(),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
enum Boundary {
    #[default]
    None,
    Continued,
    Paragraph,
}

/// Builds runs from the words and the text between them.
#[derive(Default)]
pub(super) struct Runs {
    runs: Vec<Run>,
    run: Run,
    length: usize,
    context: Context,
    has_words: bool,
    /// White space that becomes one space if the run goes on.
    space: Option<(Span, bool)>,
    /// What came before the next run.
    boundary: Boundary,
}

impl Runs {
    pub fn boundary(&mut self, paragraph: bool) {
        self.flush();
        if paragraph {
            self.boundary = Boundary::Paragraph;
        } else if self.boundary == Boundary::None {
            self.boundary = Boundary::Continued;
        }
    }

    pub fn space(&mut self, span: Span, exact: bool) {
        if self.length > 0 {
            self.space = Some(match self.space {
                Some((space, _)) => (Span::new(space.from, span.to), false),
                None => (span, exact),
            });
        }
    }

    pub fn word(&mut self, text: &str, units: usize, span: Span, exact: bool, context: Context) {
        self.emit(text, units, span, exact, context);
        self.has_words = true;
    }

    /// Adds ASCII source that starts with a word and is its own text.
    pub fn plain<U: Unit>(&mut self, source: &[U], span: Span, context: Context) {
        self.word("", 0, span, true, context);
        U::push_ascii(source, &mut self.run.text);
        self.length += source.len();
    }

    pub fn placeholder(&mut self, text: &str, span: Span, context: Context) {
        self.emit(text, text.len(), span, false, context);
        let range = Span::new(self.length - text.len(), self.length);
        self.run.placeholders.push(range);
    }

    /// Makes the last placeholder, if it is for the command at `from`, stand
    /// for its next argument too.
    pub fn extend_placeholder(&mut self, from: usize, to: usize) -> bool {
        match self.run.segments.last_mut() {
            Some(last) if last.source.from == from => {
                last.source.to = to;
                self.space = None;
                true
            }
            _ => false,
        }
    }

    pub fn emit(&mut self, text: &str, units: usize, span: Span, exact: bool, context: Context) {
        if self.length > 0 && self.context != context {
            self.boundary(self.context.role == Role::Headers || context.role == Role::Headers);
        }
        if self.length == 0 {
            // What ends the clause before a footnote isn't a start.
            if self.boundary == Boundary::Continued && matches!(text, "," | "." | ";" | ":") {
                return;
            }
            self.context = context;
            self.run.role = context.role;
            self.run.continued = self.boundary == Boundary::Continued;
            self.boundary = Boundary::None;
        } else if let Some((span, exact)) = self.space.take() {
            self.segment(" ", 1, span, exact);
        }
        self.space = None;
        self.segment(text, units, span, exact);
    }

    fn segment(&mut self, text: &str, units: usize, source: Span, exact: bool) {
        match self.run.segments.last_mut() {
            Some(last) if exact && last.exact && last.source.to == source.from => {
                last.source.to = source.to;
            }
            _ => self.run.segments.push(Segment {
                text: self.length,
                source,
                exact,
            }),
        }
        self.run.text.push_str(text);
        self.length += units;
    }

    fn flush(&mut self) {
        let run = core::mem::take(&mut self.run);
        // Punctuation and placeholders alone aren't prose.
        if self.has_words {
            self.runs.push(run);
        }
        self.has_words = false;
        self.length = 0;
        self.space = None;
    }

    pub fn finish(mut self) -> Vec<Run> {
        self.flush();
        self.runs
    }
}
