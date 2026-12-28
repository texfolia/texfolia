pub(crate) mod commands;
pub(crate) mod lint;

use alloc::vec::Vec;

pub(crate) use lint::Variant;
use lint::{FrameLint, LintState};

use crate::{
    rules::Rule,
    text::{Unit, ascii, at, is_js_space, is_word, starts_with},
};

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct Span {
    pub from: usize,
    pub to: usize,
}

impl Span {
    pub const fn new(from: usize, to: usize) -> Self {
        Self { from, to }
    }

    pub(crate) fn overlaps(self, other: Self) -> bool {
        self.from == other.from || (self.from < other.to && other.from < self.to)
    }

    pub(crate) fn offset(self, base: usize) -> Self {
        Self::new(self.from + base, self.to + base)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Mode {
    Text,
    Math,
    TextInMath,
    Code,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EnvironmentKind {
    Text,
    Math,
    Code,
    Verbatim,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Delimiter {
    Dollar,
    DoubleDollar,
    Parenthesis,
    Bracket,
}

impl Delimiter {
    pub(crate) fn open(self) -> &'static str {
        match self {
            Self::Dollar => "$",
            Self::DoubleDollar => "$$",
            Self::Parenthesis => r"\(",
            Self::Bracket => r"\[",
        }
    }

    pub(crate) fn close(self) -> &'static str {
        match self {
            Self::Parenthesis => r"\)",
            Self::Bracket => r"\]",
            _ => self.open(),
        }
    }

    fn inline(self) -> bool {
        matches!(self, Self::Dollar | Self::Parenthesis)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EventKind {
    Command,
    EnvironmentStart(EnvironmentKind),
    EnvironmentEnd,
    MathStart(Delimiter),
    MathEnd(Delimiter),
    GroupStart { optional: bool, argument: bool },
    GroupEnd { optional: bool },
    Comment,
    Verbatim,
    Escape,
    Text,
    Number,
    Punctuation,
    Operator,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Event {
    pub span: Span,
    pub kind: EventKind,
    pub mode: Mode,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum FrameKind {
    Root,
    Group,
    Optional,
    Environment { name: Span, kind: EnvironmentKind },
    Math(Delimiter),
}

impl FrameKind {
    fn math(self) -> bool {
        matches!(
            self,
            Self::Math(_)
                | Self::Environment {
                    kind: EnvironmentKind::Math,
                    ..
                }
        )
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Arguments {
    mode: Mode,
    crossed_line: bool,
    /// Only an optional argument may follow, as after \begin{figure}.
    optional_only: bool,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Definition {
    None,
    Parameters,
    Body,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Frame {
    kind: FrameKind,
    mode: Mode,
    operator_end: Option<usize>,
    script: bool,
    arguments: Option<Arguments>,
    arguments_after: Option<Arguments>,
    definition: Definition,
}

impl Frame {
    fn new(kind: FrameKind, mode: Mode) -> Self {
        Self {
            kind,
            mode,
            operator_end: None,
            script: false,
            arguments: None,
            arguments_after: None,
            definition: Definition::None,
        }
    }

    fn mode(self) -> Mode {
        if self.definition == Definition::None {
            self.mode
        } else {
            Mode::Code
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct OpenEnvironment {
    name: Span,
    directive: Span,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct OpenMath {
    delimiter: Delimiter,
    span: Span,
    depth: usize,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) struct State {
    frames: Vec<Frame>,
    /// What the lint rules track for each frame, kept apart so frames stay
    /// cheap to copy.
    lints: Vec<FrameLint>,
    /// Macros the document defines to print plain text, by name hash.
    macros: alloc::sync::Arc<Vec<u32>>,
    environments: Vec<OpenEnvironment>,
    braces: Vec<usize>,
    math: Vec<OpenMath>,
    depth: usize,
    prose_end: Option<usize>,
    prose_crossed_line: bool,
    blank: bool,
    lint: LintState,
}

impl Default for State {
    fn default() -> Self {
        Self {
            frames: alloc::vec![Frame::new(FrameKind::Root, Mode::Text)],
            lints: alloc::vec![FrameLint::default()],
            macros: alloc::sync::Arc::default(),
            environments: Vec::new(),
            braces: Vec::new(),
            math: Vec::new(),
            depth: 0,
            prose_end: None,
            prose_crossed_line: false,
            blank: true,
            lint: LintState::default(),
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Change {
    pub old: Span,
    pub new_end: usize,
}

impl Change {
    pub fn suffix(self, offset: usize) -> usize {
        offset - self.old.to + self.new_end
    }

    fn point(self, offset: usize) -> Option<usize> {
        if offset < self.old.from {
            Some(offset)
        } else if offset >= self.old.to {
            Some(self.suffix(offset))
        } else {
            None
        }
    }

    fn end(self, offset: usize) -> Option<usize> {
        if offset <= self.old.from {
            Some(offset)
        } else if offset >= self.old.to {
            Some(self.suffix(offset))
        } else {
            None
        }
    }

    pub fn span(self, span: Span) -> Option<Span> {
        if span.to <= self.old.from {
            Some(span)
        } else if span.from >= self.old.to {
            Some(Span::new(self.suffix(span.from), self.suffix(span.to)))
        } else {
            None
        }
    }
}

impl State {
    pub fn checkpoint_cost(&self) -> usize {
        // Snapshot space should grow with the input even when every line opens a group.
        self.frames.len() + self.environments.len() + self.braces.len() + self.math.len()
    }

    pub fn remap(&mut self, change: Change) -> Option<()> {
        for frame in &mut self.frames {
            if let FrameKind::Environment { name, .. } = &mut frame.kind {
                *name = change.span(*name)?;
            }
        }
        for lint in &mut self.lints {
            lint.remap(change)?;
        }
        self.lint.remap(change)?;
        for open in &mut self.environments {
            open.name = change.span(open.name)?;
            open.directive = change.span(open.directive)?;
        }
        for brace in &mut self.braces {
            *brace = change.point(*brace)?;
        }
        for open in &mut self.math {
            open.span = change.span(open.span)?;
        }
        if let Some(end) = &mut self.prose_end {
            *end = change.end(*end)?;
        }
        Some(())
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum ProblemKind {
    UnexpectedEnvironment(Span),
    MismatchedEnvironment {
        found: Span,
        expected: Span,
    },
    UnclosedEnvironment(Span),
    UnexpectedBrace,
    UnclosedBrace,
    UnclosedMath(Delimiter),
    NestedMath {
        found: Delimiter,
        expected: Delimiter,
    },
    UnexpectedMath(Delimiter),
    MismatchedMath {
        found: Delimiter,
        expected: Delimiter,
    },
    Ellipsis,
    MathOperator,
    NonbreakingSpace {
        command: Span,
    },
    /// A problem from the lint pass. The variant tells apart the messages and
    /// fixes of rules that find more than one kind of problem.
    Lint(Rule, Variant),
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) struct Problem {
    pub span: Span,
    pub kind: ProblemKind,
    /// A second range a lint problem's message or fix needs, such as the
    /// closing delimiter. It is the span itself when there is none.
    pub aux: Span,
}

impl Problem {
    pub fn remap(&mut self, change: Change) -> Option<()> {
        let ends = |span: Span| Some(Span::new(change.end(span.from)?, change.end(span.to)?));
        self.span = match self.kind {
            ProblemKind::NonbreakingSpace { .. } | ProblemKind::Lint(..) => ends(self.span)?,
            _ => change.span(self.span)?,
        };
        self.aux = ends(self.aux)?;
        match &mut self.kind {
            ProblemKind::UnexpectedEnvironment(name) | ProblemKind::UnclosedEnvironment(name) => {
                *name = change.span(*name)?;
            }
            ProblemKind::MismatchedEnvironment { found, expected } => {
                *found = change.span(*found)?;
                *expected = change.span(*expected)?;
            }
            ProblemKind::NonbreakingSpace { command } => *command = change.span(*command)?,
            _ => {}
        }
        Some(())
    }
}

/// What a scan is for.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) struct Keep {
    /// Keep the event stream.
    pub events: bool,
    /// Run the lint rules.
    pub lint: bool,
}

impl Keep {
    pub const ALL: Self = Self {
        events: true,
        lint: true,
    };
    pub const EVENTS: Self = Self {
        events: true,
        lint: false,
    };
    pub const PROBLEMS: Self = Self {
        events: false,
        lint: true,
    };
}

pub(crate) struct Scanner<'a, U> {
    text: &'a [U],
    pub state: State,
    pub problems: Vec<Problem>,
    pub comments: Vec<Span>,
    pub events: Vec<Event>,
    pub base: usize,
    pub keep: Keep,
    /// Whether the event being emitted pushed a frame, so the frame below the
    /// top is the one that contains it.
    pushed: bool,
}

impl<'a, U: Unit> Scanner<'a, U> {
    pub fn new(text: &'a [U], state: State, base: usize, keep: Keep) -> Self {
        Self {
            text,
            state,
            problems: Vec::new(),
            comments: Vec::new(),
            events: Vec::new(),
            base,
            keep,
            pushed: false,
        }
    }

    fn top(&self) -> Frame {
        *self.state.frames.last().unwrap()
    }

    fn top_kind(&self) -> FrameKind {
        self.state.frames.last().unwrap().kind
    }

    fn top_mut(&mut self) -> &mut Frame {
        self.state.frames.last_mut().unwrap()
    }

    fn push(&mut self, frame: Frame) {
        let parent = self.top_mut();
        parent.arguments = None;
        parent.operator_end = None;
        self.state.frames.push(frame);
        self.state.lints.push(FrameLint::default());
        self.pushed = true;
    }

    fn sibling(&mut self, operator_end: Option<usize>) {
        let frame = self.top_mut();
        frame.operator_end = operator_end;
        frame.arguments = None;
    }

    fn report(&mut self, span: Span, kind: ProblemKind) {
        self.problems.push(Problem {
            span,
            kind,
            aux: span,
        });
    }

    fn emit(&mut self, span: Span, kind: EventKind, mode: Mode) {
        if self.keep.lint {
            self.lint(Event { span, kind, mode });
        }
        self.pushed = false;
        if self.keep.events {
            self.keep_event(span, kind, mode);
        }
    }

    fn keep_event(&mut self, span: Span, kind: EventKind, mode: Mode) {
        self.events.push(Event {
            span: Span::new(span.from - self.base, span.to - self.base),
            kind,
            mode,
        });
    }

    fn pop(&mut self) {
        let frame = self.state.frames.pop().unwrap();
        self.state.lints.pop();
        if frame.kind == FrameKind::Group {
            // Code such as a column type >{$}c<{$} or a macro body {$$} may
            // leave math open on purpose.
            self.unclose_math_at_depth(frame.mode != Mode::Code);
            self.state.depth -= 1;
        }
        let parent = self.top_mut();
        parent.operator_end = None;
        parent.arguments = frame.arguments_after.map(|args| Arguments {
            crossed_line: false,
            ..args
        });
        if parent.definition == Definition::Body && frame.kind == FrameKind::Group {
            parent.definition = Definition::None;
        }
    }

    fn unclose_math_at_depth(&mut self, report: bool) {
        while self
            .state
            .math
            .last()
            .is_some_and(|open| open.depth == self.state.depth)
        {
            let open = self.state.math.pop().unwrap();
            if report {
                self.report(open.span, ProblemKind::UnclosedMath(open.delimiter));
            }
        }
    }

    fn open_group(&mut self, from: usize, optional: bool) {
        let parent = self.top();
        let mut arguments = parent.arguments;
        // \begin{figure} {…}: a group after an environment that takes no braced
        // argument is its content.
        if arguments.is_some_and(|args| args.optional_only) && !optional {
            arguments = None;
        }
        let mode = arguments.map_or(parent.mode(), |args| args.mode);
        let mut frame = Frame::new(
            if optional {
                FrameKind::Optional
            } else {
                FrameKind::Group
            },
            mode,
        );
        frame.script = parent.operator_end == Some(from);
        frame.arguments_after = arguments;
        if parent.definition == Definition::Parameters && !optional {
            self.top_mut().definition = Definition::Body;
        }
        self.push(frame);
        if !optional {
            self.state.braces.push(from);
            self.state.depth += 1;
        }
        self.emit(
            Span::new(from, from + 1),
            EventKind::GroupStart {
                optional,
                argument: arguments.is_some(),
            },
            mode,
        );
    }

    fn close_group(&mut self, span: Span, optional: bool) {
        let target = if optional {
            FrameKind::Optional
        } else {
            FrameKind::Group
        };
        if !optional && self.state.braces.pop().is_none() {
            self.report(span, ProblemKind::UnexpectedBrace);
        }
        let frame = if optional {
            (self.top().kind == target).then_some(self.state.frames.len() - 1)
        } else {
            self.state
                .frames
                .iter()
                .rposition(|frame| frame.kind == target)
        };
        if let Some(index) = frame {
            self.emit(
                span,
                EventKind::GroupEnd { optional },
                self.state.frames[index].mode,
            );
            while self.state.frames.len() > index + 1 {
                self.pop();
            }
            self.pop();
        } else {
            self.sibling(None);
            self.emit(span, EventKind::Punctuation, self.top().mode());
        }
    }

    fn abandon_options(&mut self) {
        while self.top().kind == FrameKind::Optional {
            self.pop();
            self.top_mut().arguments = None;
        }
    }

    fn same_name(&self, a: Span, b: Span) -> bool {
        self.text[a.from..a.to] == self.text[b.from..b.to]
    }

    fn braced_name(&self, after: usize) -> Option<(Span, usize)> {
        let mut offset = after;
        while matches!(at(self.text, offset), 32 | 9) {
            offset += 1;
        }
        if at(self.text, offset) != 123 {
            return None;
        }
        let start = offset + 1;
        offset = start;
        loop {
            match at(self.text, offset) {
                10 | 13 | 37 | 92 | 123 | 36 | 91 | 93 | u32::MAX => return None,
                125 => return Some((trim(self.text, Span::new(start, offset)), offset + 1)),
                _ => offset += 1,
            }
        }
    }

    fn begin_environment(&mut self, span: Span, name: Span) {
        self.abandon_options();
        self.state.environments.push(OpenEnvironment {
            name,
            directive: span,
        });
        let kind = environment_kind(
            ascii(&self.text[name.from..name.to], &mut [0; 32]).unwrap_or_default(),
        );
        let mode = match (kind, self.top().mode()) {
            (_, Mode::Code) | (EnvironmentKind::Code | EnvironmentKind::Verbatim, _) => Mode::Code,
            (EnvironmentKind::Math, _) => Mode::Math,
            (_, mode) => mode,
        };
        let mut frame = Frame::new(FrameKind::Environment { name, kind }, mode);
        if matches!(kind, EnvironmentKind::Text | EnvironmentKind::Code) {
            frame.arguments = Some(Arguments {
                mode: Mode::Code,
                crossed_line: false,
                optional_only: no_braced_arguments(
                    ascii(&self.text[name.from..name.to], &mut [0; 32]).unwrap_or_default(),
                ),
            });
        }
        self.push(frame);
        self.emit(span, EventKind::EnvironmentStart(kind), mode);
    }

    fn end_environment(&mut self, span: Span, name: Span) {
        let environments = &self.state.environments;
        if let Some(index) = environments
            .iter()
            .rposition(|open| self.same_name(open.name, name))
        {
            while self.state.environments.len() > index + 1 {
                let open = self.state.environments.pop().unwrap();
                self.report(open.directive, ProblemKind::UnclosedEnvironment(open.name));
            }
            self.state.environments.pop();
        } else if let Some(open) = environments.last() {
            self.report(
                span,
                ProblemKind::MismatchedEnvironment {
                    found: name,
                    expected: open.name,
                },
            );
        } else {
            self.report(span, ProblemKind::UnexpectedEnvironment(name));
        }
        self.emit(span, EventKind::EnvironmentEnd, self.top().mode());
        self.abandon_options();
        let mut matching = None;
        for (index, frame) in self.state.frames.iter().enumerate().rev() {
            let FrameKind::Environment { name: opened, .. } = frame.kind else {
                break;
            };
            if self.same_name(opened, name) {
                matching = Some(index);
                break;
            }
        }
        if matches!(self.top().kind, FrameKind::Environment { .. }) {
            let index = matching.unwrap_or(self.state.frames.len() - 1);
            while self.state.frames.len() > index + 1 {
                self.pop();
            }
            self.pop();
        } else {
            self.sibling(None);
        }
    }

    fn math(&mut self, span: Span, delimiter: Delimiter, role: MathRole) {
        let open = self
            .state
            .math
            .last()
            .copied()
            .filter(|open| open.depth == self.state.depth);
        match (open, role) {
            (Some(open), MathRole::Open) => {
                self.report(
                    span,
                    ProblemKind::NestedMath {
                        found: delimiter,
                        expected: open.delimiter,
                    },
                );
            }
            (Some(open), MathRole::Close | MathRole::Either) => {
                if open.delimiter != delimiter {
                    self.report(
                        span,
                        ProblemKind::MismatchedMath {
                            found: delimiter,
                            expected: open.delimiter,
                        },
                    );
                }
                self.state.math.pop();
            }
            (None, MathRole::Close) => self.report(span, ProblemKind::UnexpectedMath(delimiter)),
            (None, MathRole::Open | MathRole::Either) => {
                self.state.math.push(OpenMath {
                    delimiter,
                    span,
                    depth: self.state.depth,
                });
            }
        }
        let top = self.top();
        if role != MathRole::Open && top.kind == FrameKind::Math(delimiter) {
            self.emit(span, EventKind::MathEnd(delimiter), top.mode());
            self.pop();
        } else if role != MathRole::Close && !top.kind.math() {
            if !delimiter.inline() {
                self.abandon_options();
            }
            let mode = if self.top().mode() == Mode::Code {
                Mode::Code
            } else {
                Mode::Math
            };
            self.push(Frame::new(FrameKind::Math(delimiter), mode));
            self.emit(span, EventKind::MathStart(delimiter), mode);
        } else {
            let kind = if role == MathRole::Open {
                EventKind::MathStart(delimiter)
            } else {
                EventKind::MathEnd(delimiter)
            };
            self.emit(span, kind, top.mode());
            self.sibling(None);
        }
    }

    fn line_break(&mut self, offset: usize, has_lf: bool) {
        if self.state.blank
            && let Some(index) = self.state.frames.iter().position(
                |frame| matches!(frame.kind, FrameKind::Math(delimiter) if delimiter.inline()),
            )
        {
            while self.state.frames.len() > index + 1 {
                self.pop();
            }
            let frame = self.top();
            let FrameKind::Math(delimiter) = frame.kind else {
                unreachable!()
            };
            if self
                .state
                .math
                .last()
                .is_some_and(|open| open.depth == self.state.depth && open.delimiter.inline())
            {
                let open = self.state.math.pop().unwrap();
                self.report(open.span, ProblemKind::UnclosedMath(open.delimiter));
            }
            self.emit(
                Span::new(offset, offset),
                EventKind::MathEnd(delimiter),
                frame.mode(),
            );
            self.pop();
        }
        self.state.blank = true;
        let top = self.top_mut();
        top.operator_end = None;
        top.arguments = top
            .arguments
            .filter(|args| has_lf && !args.crossed_line)
            .map(|args| Arguments {
                crossed_line: true,
                ..args
            });
        if has_lf {
            if self.state.prose_crossed_line {
                self.state.prose_end = None;
            }
            self.state.prose_crossed_line = self.state.prose_end.is_some();
        }
    }

    /// Run until EOF or until the caller elects to stop immediately after a line break.
    pub fn run(
        &mut self,
        mut offset: usize,
        mut checkpoint: impl FnMut(&mut Self, usize) -> bool,
    ) -> usize {
        let text = self.text;
        while offset < text.len() {
            let mut character = at(text, offset);
            let verbatim = match self.top_kind() {
                FrameKind::Environment {
                    kind: EnvironmentKind::Verbatim,
                    name,
                } => Some(name),
                _ => None,
            };
            if matches!(character, 10 | 13) {
                let before = offset;
                offset += if character == 13 && at(text, offset + 1) == 10 {
                    2
                } else {
                    1
                };
                if verbatim.is_some() {
                    self.emit(Span::new(before, offset), EventKind::Verbatim, Mode::Code);
                } else {
                    self.line_break(before, at(text, offset - 1) == 10);
                }
                if checkpoint(self, offset) {
                    break;
                }
                continue;
            }
            if let Some(name) = verbatim {
                if starts_with(text, offset, b"\\end")
                    && let Some((found, to)) = self.braced_name(offset + 4)
                    && self.same_name(name, found)
                {
                    self.end_environment(Span::new(offset, to), found);
                    offset = to;
                } else {
                    let from = offset;
                    offset += 1;
                    while !matches!(at(text, offset), 10 | 13 | 92 | u32::MAX) {
                        offset += 1;
                    }
                    self.emit(Span::new(from, offset), EventKind::Verbatim, Mode::Code);
                }
                continue;
            }
            if matches!(character, 32 | 9) {
                offset += 1;
                character = at(text, offset);
                if matches!(character, 32 | 9 | 10 | 13 | u32::MAX) {
                    continue;
                }
            }
            self.state.blank = false;
            let previous_prose = self.state.prose_end.take();
            self.state.prose_crossed_line = false;
            let from = offset;
            let unit = Span::new(from, from + 1);
            offset = match character {
                37 => {
                    let to = U::find(text, b'\n', from + 1).unwrap_or(text.len());
                    let span = Span::new(from, to);
                    self.emit(span, EventKind::Comment, self.top().mode());
                    // Only directives are needed by diagnostics. All comments are in the event stream.
                    let mut head = from + 1;
                    while head < to && at(text, head) == 37 {
                        head += 1;
                    }
                    while head < to && matches!(at(text, head), 32 | 9) {
                        head += 1;
                    }
                    if starts_with(text, head, b"texfolia-ignore") {
                        self.comments.push(span);
                    }
                    self.sibling(None);
                    to
                }
                123 => {
                    self.open_group(from, false);
                    unit.to
                }
                125 => {
                    self.close_group(unit, false);
                    unit.to
                }
                91 if matches!(
                    self.top_kind(),
                    FrameKind::Root
                        | FrameKind::Group
                        | FrameKind::Environment {
                            kind: EnvironmentKind::Text | EnvironmentKind::Code,
                            ..
                        }
                ) =>
                {
                    self.open_group(from, true);
                    unit.to
                }
                93 => {
                    self.close_group(unit, true);
                    unit.to
                }
                36 => {
                    let double = at(text, from + 1) == 36;
                    let span = Span::new(from, from + if double { 2 } else { 1 });
                    self.math(
                        span,
                        if double {
                            Delimiter::DoubleDollar
                        } else {
                            Delimiter::Dollar
                        },
                        MathRole::Either,
                    );
                    span.to
                }
                92 => self.command(from, previous_prose),
                _ => self.token(from),
            };
        }
        offset
    }

    fn command(&mut self, from: usize, previous_prose: Option<usize>) -> usize {
        let text = self.text;
        let mode = self.top().mode();
        let next = at(text, from + 1);
        let math = match next {
            40 => Some((Delimiter::Parenthesis, MathRole::Open)),
            41 => Some((Delimiter::Parenthesis, MathRole::Close)),
            91 => Some((Delimiter::Bracket, MathRole::Open)),
            93 => Some((Delimiter::Bracket, MathRole::Close)),
            _ => None,
        };
        if let Some((delimiter, role)) = math {
            self.math(Span::new(from, from + 2), delimiter, role);
            return from + 2;
        }
        if !letter_or_at(next) {
            let to = if matches!(next, 10 | 13 | u32::MAX) {
                from + 1
            } else {
                from + 1 + U::char_len(text, from + 1)
            };
            self.emit(Span::new(from, to), EventKind::Escape, mode);
            self.sibling(None);
            return to;
        }
        let mut end = U::letters_end(text, from + 2);
        while letter_or_at(at(text, end)) {
            end += 1;
        }
        let to = end + usize::from(at(text, end) == 42);
        let mut buffer = [0; 32];
        let name = ascii(&text[from + 1..end], &mut buffer).unwrap_or_default();
        if to == end
            && matches!(name, b"begin" | b"end")
            && let Some((name_span, to)) = self.braced_name(end)
            && name_span.from < name_span.to
        {
            let span = Span::new(from, to);
            if name == b"begin" {
                self.begin_environment(span, name_span);
            } else {
                self.end_environment(span, name_span);
            }
            return to;
        }
        if matches!(name, b"verb" | b"Verb" | b"lstinline") {
            let mut start = to;
            if name == b"lstinline" && at(text, start) == 91 {
                // \lstinline[language=C]|code|
                while !matches!(at(text, start), 93 | 10 | 13 | u32::MAX) {
                    start += 1;
                }
                start += usize::from(at(text, start) == 93);
            }
            let delimiter = at(text, start);
            if !letter_or_at(delimiter)
                && !matches!(delimiter, 9 | 10 | 13 | 32 | u32::MAX)
                && (delimiter != 123 || name == b"lstinline")
            {
                let close = if delimiter == 123 { 125 } else { delimiter };
                let mut end = start + U::char_len(text, start);
                while !matches!(at(text, end), 10 | 13 | u32::MAX) {
                    let length = U::char_len(text, end);
                    let closed = if close == delimiter {
                        text[end..end + length] == text[start..start + U::char_len(text, start)]
                    } else {
                        at(text, end) == close
                    };
                    end += length;
                    if closed {
                        break;
                    }
                }
                self.emit(Span::new(from, end), EventKind::Verbatim, Mode::Code);
                self.sibling(None);
                return end;
            }
        }
        let span = Span::new(from, to);
        self.emit(span, EventKind::Command, mode);
        self.sibling(None);
        if mode == Mode::Code {
            return to;
        }
        if mode == Mode::Text
            && to == end
            && is_reference(name)
            && !self.lint_off()
            && let Some(start) = previous_prose
            && start < from
            && U::bmp_before(text, start).is_some_and(is_word)
        {
            self.report(
                Span::new(start, to),
                ProblemKind::NonbreakingSpace { command: span },
            );
        }
        if to == end && matches!(name, b"def" | b"gdef" | b"edef" | b"xdef") {
            self.top_mut().definition = Definition::Parameters;
            return to;
        }
        let argument_mode = if nonprose(name) || is_cite(&text[from + 1..end]) {
            Mode::Code
        } else if name == b"ensuremath" {
            Mode::Math
        } else if mode == Mode::Math
            && ((to == end && text_in_math(name)) || name == b"operatorname")
        {
            Mode::TextInMath
        } else {
            mode
        };
        self.top_mut().arguments = Some(Arguments {
            mode: argument_mode,
            crossed_line: false,
            optional_only: false,
        });
        to
    }

    fn token(&mut self, from: usize) -> usize {
        let text = self.text;
        let class = token_class(at(text, from));
        let mut to = from + 1;
        let top = self.top();
        let mode = top.mode();
        let kind = match class {
            Token::Number => {
                while token_class(at(text, to)) == Token::Number {
                    to += 1;
                }
                if at(text, to) == 46 && token_class(at(text, to + 1)) == Token::Number {
                    to += 2;
                    while token_class(at(text, to)) == Token::Number {
                        to += 1;
                    }
                }
                EventKind::Number
            }
            Token::Text => {
                to = text_end(text, U::letters_end(text, to));
                EventKind::Text
            }
            Token::Punctuation => {
                while token_class(at(text, to)) == class {
                    to += 1;
                }
                EventKind::Punctuation
            }
            Token::Operator => EventKind::Operator,
            Token::Boundary => EventKind::Punctuation,
        };
        let span = Span::new(from, to);
        if mode == Mode::Math
            && !self.lint_off()
            && kind == EventKind::Text
            && to - from <= 6
            && !(if top.kind == FrameKind::Group {
                top.script
            } else {
                top.operator_end == Some(from)
            })
            && is_operator(ascii(&text[from..to], &mut [0; 32]).unwrap_or_default())
        {
            self.report(span, ProblemKind::MathOperator);
        }
        if mode == Mode::Text && !self.lint_off() {
            self.state.prose_end = Some(to);
            if kind == EventKind::Punctuation && to - from >= 3 {
                let mut offset = from;
                while offset + 3 <= to {
                    if starts_with(text, offset, b"...")
                        && (offset == from || at(text, offset - 1) != 46)
                        && at(text, offset + 3) != 46
                    {
                        self.report(Span::new(offset, offset + 3), ProblemKind::Ellipsis);
                        offset += 3;
                    } else {
                        offset += 1;
                    }
                }
            }
        }
        self.emit(span, kind, mode);
        self.sibling((class == Token::Operator).then_some(to));
        if class == Token::Text && mode == Mode::Text {
            return self.words(span);
        }
        to
    }

    /// Reads on past the plain words after `word`, which was just emitted:
    /// `word word, well-known word`. Most of a document is this, and one word
    /// after another only moves the end of the prose and the lint pass's run,
    /// so the state is written once, after the last of them. It must end up
    /// as `token` and `lint_word` would leave it for each token on its own.
    fn words(&mut self, mut word: Span) -> usize {
        if !self.calm() {
            return word.to;
        }
        let text = self.text;
        let first = word.from;
        let mut run_start = self.state.lint.run_start;
        let mut last_run = self.state.lint.last_run;
        loop {
            let (separator, from) = match at(text, word.to) {
                32 => (None, word.to + 1),
                44 if at(text, word.to + 1) == 32 => (Some(EventKind::Punctuation), word.to + 2),
                45 => (Some(EventKind::Operator), word.to + 1),
                _ => break,
            };
            let letters = U::letters_end(text, from);
            let to = text_end(text, letters);
            // The full path looks for 640x480 and acute accents (U+00B4).
            if to == from
                || (to == from + 1 && matches!(at(text, from), 120 | 88))
                || (to > letters && U::contains(&text[letters..to], 0xb4))
            {
                break;
            }
            if separator != Some(EventKind::Operator) {
                let end = word.to + usize::from(separator.is_some());
                last_run = Some(Span::new(run_start, end));
                run_start = from;
            }
            if self.keep.events {
                if let Some(kind) = separator {
                    self.keep_event(Span::new(word.to, word.to + 1), kind, Mode::Text);
                }
                self.keep_event(Span::new(from, to), EventKind::Text, Mode::Text);
            }
            word = Span::new(from, to);
        }
        if word.from != first {
            self.state.prose_end = Some(word.to);
            self.state.lint.read_words(word, run_start, last_run);
        }
        word.to
    }

    pub fn finish(&mut self) {
        if self.keep.lint {
            self.lint_finish();
        }
        while self.state.frames.len() > 1 {
            self.pop();
        }
        let problems = self
            .state
            .environments
            .iter()
            .map(|open| (open.directive, ProblemKind::UnclosedEnvironment(open.name)))
            .chain(
                self.state
                    .braces
                    .iter()
                    .map(|&offset| (Span::new(offset, offset + 1), ProblemKind::UnclosedBrace)),
            )
            .chain(
                self.state
                    .math
                    .iter()
                    .map(|open| (open.span, ProblemKind::UnclosedMath(open.delimiter))),
            )
            .collect::<Vec<_>>();
        for (span, kind) in problems {
            self.report(span, kind);
        }
    }
}

#[derive(Clone, Copy, Eq, PartialEq)]
enum MathRole {
    Open,
    Close,
    Either,
}

#[derive(Clone, Copy, Eq, PartialEq)]
enum Token {
    Boundary,
    Number,
    Operator,
    Punctuation,
    Text,
}

/// `token_class` for ASCII. A table: the scanner classifies every character of
/// every word, and a `match` compiled to an out-of-line call and an indirect
/// jump per character.
const ASCII_TOKENS: [Token; 128] = {
    let mut table = [Token::Text; 128];
    let mut character = 0;
    while character < 128 {
        table[character] = match character as u8 {
            48..=57 => Token::Number,
            33 | 38 | 42 | 43 | 45 | 47 | 60..=62 | 94 | 95 | 124 => Token::Operator,
            34 | 39..=41 | 44 | 46 | 58 | 59 | 63 | 96 | 126 => Token::Punctuation,
            9 | 10 | 13 | 32 | 36 | 37 | 91..=93 | 123 | 125 => Token::Boundary,
            _ => Token::Text,
        };
        character += 1;
    }
    table
};

#[inline(always)]
fn token_class(character: u32) -> Token {
    if character < 128 {
        ASCII_TOKENS[character as usize]
    } else if character == u32::MAX {
        // `at` past the end of the text.
        Token::Boundary
    } else {
        Token::Text
    }
}

/// The end of the text token that has reached `to`.
#[inline(always)]
fn text_end<U: Unit>(text: &[U], mut to: usize) -> usize {
    while token_class(at(text, to)) == Token::Text {
        to += 1;
    }
    to
}

fn letter_or_at(character: u32) -> bool {
    matches!(character, 64..=90 | 97..=122)
}

pub(crate) fn trim<U: Unit>(text: &[U], mut span: Span) -> Span {
    while span.from < span.to && U::bmp_at(text, span.from).is_some_and(is_js_space) {
        span.from += U::char_len(text, span.from);
    }
    while span.from < span.to && U::bmp_before(text, span.to).is_some_and(is_js_space) {
        span.to -= 1;
        while span.to > span.from && U::bmp_at(text, span.to).is_none() {
            span.to -= 1;
        }
    }
    span
}

pub(crate) fn environment_kind(name: &[u8]) -> EnvironmentKind {
    match name {
        b"verbatim" | b"verbatim*" | b"lstlisting" | b"minted" | b"Verbatim" | b"BVerbatim"
        | b"LVerbatim" | b"alltt" | b"comment" => EnvironmentKind::Verbatim,
        b"equation" | b"equation*" | b"align" | b"align*" | b"aligned" | b"gather" | b"gather*"
        | b"multline" | b"multline*" | b"flalign" | b"flalign*" | b"alignat" | b"alignat*"
        | b"eqnarray" | b"eqnarray*" | b"math" | b"displaymath" | b"split" | b"cases"
        | b"matrix" | b"pmatrix" | b"bmatrix" | b"Bmatrix" | b"vmatrix" | b"Vmatrix"
        | b"smallmatrix" | b"array" | b"alignedat" | b"gathered" | b"multlined" | b"dcases"
        | b"rcases" | b"subarray" | b"CD" | b"mathpar" | b"dmath" | b"dmath*" | b"dgroup"
        | b"dgroup*" | b"darray" | b"IEEEeqnarray" | b"IEEEeqnarray*" => EnvironmentKind::Math,
        b"tikzpicture" | b"pgfpicture" | b"pspicture" | b"circuitikz" | b"forest" | b"axis"
        | b"filecontents" | b"filecontents*" | b"tikzcd" | b"prooftree" => EnvironmentKind::Code,
        _ => EnvironmentKind::Text,
    }
}

fn is_reference(name: &[u8]) -> bool {
    matches!(
        name,
        b"ref" | b"eqref" | b"pageref" | b"vref" | b"cite" | b"citep" | b"parencite"
    )
}

fn nonprose(name: &[u8]) -> bool {
    matches!(
        name,
        b"label"
            | b"ref"
            | b"eqref"
            | b"pageref"
            | b"vref"
            | b"cref"
            | b"Cref"
            | b"autoref"
            | b"nameref"
            | b"url"
            | b"href"
            | b"input"
            | b"include"
            | b"includeonly"
            | b"includegraphics"
            | b"usepackage"
            | b"RequirePackage"
            | b"documentclass"
            | b"bibliography"
            | b"bibliographystyle"
            | b"addbibresource"
            | b"graphicspath"
            | b"newcommand"
            | b"renewcommand"
            | b"providecommand"
            | b"DeclareMathOperator"
            | b"newenvironment"
            | b"renewenvironment"
            | b"newtheorem"
            | b"setlength"
            | b"addtolength"
            | b"setcounter"
            | b"addtocounter"
            | b"hspace"
            | b"vspace"
            | b"color"
            | b"textcolor"
            | b"pagestyle"
            | b"thispagestyle"
            | b"pagenumbering"
            | b"hypersetup"
            | b"geometry"
            | b"lstset"
            | b"tikzset"
            | b"pgfplotsset"
            | b"usetikzlibrary"
            | b"numberwithin"
            | b"verb"
            | b"tag"
    )
}

fn is_cite<U: Unit>(name: &[U]) -> bool {
    name.windows(4)
        .any(|window| starts_with(window, 0, b"cite"))
        && name
            .iter()
            .all(|unit| matches!(unit.code(), 65..=90 | 97..=122))
}

pub(crate) fn text_in_math(name: &[u8]) -> bool {
    matches!(
        name,
        b"text"
            | b"textrm"
            | b"textit"
            | b"textbf"
            | b"textsf"
            | b"texttt"
            | b"textup"
            | b"textnormal"
            | b"textsc"
            | b"textsl"
            | b"textmd"
            | b"emph"
            | b"mbox"
            | b"hbox"
            | b"fbox"
            | b"intertext"
            | b"shortintertext"
            | b"operatorname"
            | b"mathrm"
            | b"mathit"
            | b"mathsf"
            | b"mathtt"
            | b"mathbf"
            | b"mathcal"
            | b"mathbb"
            | b"mathfrak"
            | b"mathscr"
    )
}

fn is_operator(name: &[u8]) -> bool {
    matches!(
        name,
        b"arccos"
            | b"arcsin"
            | b"arctan"
            | b"arg"
            | b"cos"
            | b"cosh"
            | b"cot"
            | b"coth"
            | b"csc"
            | b"deg"
            | b"det"
            | b"dim"
            | b"exp"
            | b"gcd"
            | b"hom"
            | b"inf"
            | b"ker"
            | b"lg"
            | b"lim"
            | b"liminf"
            | b"limsup"
            | b"ln"
            | b"log"
            | b"max"
            | b"min"
            | b"Pr"
            | b"sec"
            | b"sin"
            | b"sinh"
            | b"sup"
            | b"tan"
            | b"tanh"
    )
}

/// Environments that take no braced argument, only an optional one.
fn no_braced_arguments(name: &[u8]) -> bool {
    matches!(
        name,
        b"document"
            | b"figure"
            | b"figure*"
            | b"table"
            | b"table*"
            | b"center"
            | b"flushleft"
            | b"flushright"
            | b"itemize"
            | b"enumerate"
            | b"description"
            | b"quote"
            | b"quotation"
            | b"verse"
            | b"abstract"
            | b"titlepage"
            | b"proof"
            | b"theorem"
            | b"lemma"
            | b"proposition"
            | b"corollary"
            | b"definition"
            | b"remark"
            | b"example"
            | b"equation"
            | b"equation*"
            | b"align"
            | b"align*"
            | b"gather"
            | b"gather*"
            | b"multline"
            | b"multline*"
    )
}
