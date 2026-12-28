//! The document as a tree, built from the scanner's events.
//!
//! The leaves cover the source exactly, so a tool can rebuild any part of it
//! from the tree. A brace, math delimiter or `\begin` that nothing closes is a
//! [`SyntaxKind::Stray`] leaf, and what follows it stays where it is.

use alloc::vec::Vec;

use crate::{
    Delimiter, Document, EnvironmentKind, Event, EventKind, Span, Unit,
    scanner::{commands, trim},
    text::{ascii, at},
};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u8)]
pub enum SyntaxKind {
    /// Words, numbers, punctuation and the spaces after them.
    Text,
    Space,
    /// A line break and the next line's indentation.
    Newline,
    /// White space with a blank line in it, which ends a paragraph.
    Blank,
    Comment,
    /// A control symbol, such as `\%`.
    Escape,
    /// `\\`, with its star and option.
    LineBreak,
    /// A control symbol accent with what it applies to, such as `\'e`.
    Accent,
    /// `\verb` and the like, or the body of a verbatim environment.
    Verbatim,
    /// A control word. Its arguments are its children.
    Command,
    Group,
    /// An optional argument in brackets.
    Option,
    /// Its arguments are its first children, before `inner`.
    Environment,
    MathEnvironment,
    InlineMath,
    DisplayMath,
    /// A delimiter without its other half.
    Stray,
}

/// A node of the tree. Nodes are in source order, parents first.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct SyntaxNode {
    pub kind: SyntaxKind,
    pub span: Span,
    /// The span between the opening and closing delimiters, after a command's
    /// name or after an environment's arguments.
    pub inner: Span,
    /// The name of a command, without its star, or of an environment.
    pub name: Span,
    /// The index of the first node after this one's descendants.
    pub next: usize,
}

impl<U: Unit> Document<U> {
    /// The document's syntax tree. Empty unless the document keeps its events.
    pub fn syntax(&self) -> Vec<SyntaxNode> {
        // About half of the events are words that join the text before them.
        let events: usize = self.chunks.iter().map(|chunk| chunk.events.len()).sum();
        let mut builder = Builder {
            text: self.text(),
            nodes: Vec::with_capacity(events / 2),
            open: Vec::new(),
            end: 0,
            target: None,
        };
        for event in self.events() {
            builder.event(event);
        }
        builder.white_space(self.text().len());
        builder.nodes
    }
}

/// A node that can take an argument starting right where the last one ended.
#[derive(Clone, Copy)]
struct Target {
    node: usize,
    options: usize,
    groups: usize,
}

struct Open {
    node: usize,
    kind: SyntaxKind,
    delimiter: Option<Delimiter>,
    /// Where its content starts.
    from: usize,
    /// What this group or option is an argument of.
    target: Option<Target>,
}

struct Builder<'a, U> {
    text: &'a [U],
    nodes: Vec<SyntaxNode>,
    open: Vec<Open>,
    /// Where the last node or delimiter ended.
    end: usize,
    target: Option<Target>,
}

impl<U: Unit> Builder<'_, U> {
    fn event(&mut self, event: Event) {
        let span = event.span;
        if span.from == span.to {
            // A blank line ended inline math, whose delimiter stays stray.
            if let Some(index) = self
                .open
                .iter()
                .position(|open| open.kind == SyntaxKind::InlineMath)
            {
                self.open.truncate(index);
            }
            return;
        }
        let target = self.target.take().filter(|_| span.from == self.end);
        if event.kind == EventKind::Text
            && target.is_none()
            && let Some(last) = self.nodes.last()
            && last.kind == SyntaxKind::Text
            && last.span.to == self.end
            && (span.from == self.end
                || (span.from == self.end + 1 && at(self.text, self.end) == 32))
        {
            // The next word of the same text.
            return self.extend(self.nodes.len() - 1, span.to);
        }
        self.white_space(span.from);
        match event.kind {
            EventKind::Command => {
                self.leaf(SyntaxKind::Command, span);
                let starred = at(self.text, span.to - 1) == 42;
                let name = Span::new(span.from + 1, span.to - usize::from(starred));
                let node = self.nodes.len() - 1;
                self.nodes[node].name = name;
                let mut buffer = [0; 32];
                let name = ascii(&self.text[name.from..name.to], &mut buffer).unwrap_or_default();
                let (options, groups) = match (name, commands::info(name).arguments) {
                    (b"item", _) => (1, 0),
                    // How many it takes isn't known.
                    (_, 0) => (usize::MAX, usize::MAX),
                    (_, groups) => (usize::MAX, usize::from(groups)),
                };
                self.target = Some(Target {
                    node,
                    options,
                    groups,
                });
            }
            EventKind::EnvironmentStart(kind) => {
                let kind = if kind == EnvironmentKind::Math {
                    SyntaxKind::MathEnvironment
                } else {
                    SyntaxKind::Environment
                };
                self.start(span, kind, None, None);
                let node = self.nodes.len() - 1;
                self.nodes[node].name = self.environment_name(span);
                self.target = Some(Target {
                    node,
                    options: usize::MAX,
                    groups: usize::MAX,
                });
            }
            EventKind::EnvironmentEnd => {
                let name = self.environment_name(span);
                let text = self.text;
                let open = self.open.iter().rposition(|open| {
                    let opened = self.nodes[open.node].name;
                    matches!(
                        open.kind,
                        SyntaxKind::Environment | SyntaxKind::MathEnvironment
                    ) && text[opened.from..opened.to] == text[name.from..name.to]
                });
                self.close(open, span);
                if open.is_none() {
                    self.nodes.last_mut().unwrap().name = name;
                }
            }
            EventKind::MathStart(delimiter) => {
                let kind = match delimiter {
                    Delimiter::Dollar | Delimiter::Parenthesis => SyntaxKind::InlineMath,
                    Delimiter::DoubleDollar | Delimiter::Bracket => SyntaxKind::DisplayMath,
                };
                self.start(span, kind, Some(delimiter), None);
            }
            EventKind::MathEnd(delimiter) => {
                let open = self.math(delimiter);
                self.close(open, span);
            }
            EventKind::GroupStart {
                optional: false,
                argument,
            } => {
                let target = target.filter(|target| {
                    target.groups > 0
                        && (argument || self.nodes[target.node].kind != SyntaxKind::Stray)
                });
                self.start(span, SyntaxKind::Group, None, target);
            }
            EventKind::GroupEnd { optional: false } => {
                let open = self
                    .open
                    .iter()
                    .rposition(|open| open.kind == SyntaxKind::Group);
                self.close(open, span);
            }
            EventKind::Comment => self.leaf(SyntaxKind::Comment, span),
            EventKind::Verbatim => self.verbatim(span),
            EventKind::Escape => self.escape(span),
            // The scanner opens an option at any bracket that could be one;
            // only one right after a command or its arguments is.
            EventKind::GroupStart { optional: true, .. }
            | EventKind::GroupEnd { optional: true }
            | EventKind::Text
            | EventKind::Number
            | EventKind::Punctuation
            | EventKind::Operator => match at(self.text, span.from) {
                91 if target.is_some_and(|target| target.options > 0) => {
                    self.start(span, SyntaxKind::Option, None, target);
                }
                93 if self.open.last().map(|open| open.kind) == Some(SyntaxKind::Option) => {
                    self.close(Some(self.open.len() - 1), span);
                }
                // `\\*`
                42 if target.is_some_and(|target| {
                    self.nodes[target.node].kind == SyntaxKind::LineBreak
                }) =>
                {
                    let target = target.unwrap();
                    self.extend(target.node, span.to);
                    self.target = Some(target);
                }
                65..=90 | 97..=122 => match target {
                    // An accent takes the first letter of the word after it.
                    Some(target) if self.nodes[target.node].kind == SyntaxKind::Accent => {
                        self.extend(target.node, span.from + 1);
                        self.words(Span::new(span.from + 1, span.to));
                    }
                    _ => self.words(span),
                },
                _ => self.words(span),
            },
        }
        self.end = span.to;
    }

    fn leaf(&mut self, kind: SyntaxKind, span: Span) {
        self.nodes.push(SyntaxNode {
            kind,
            span,
            inner: Span::new(span.to, span.to),
            name: Span::new(span.from, span.from),
            next: self.nodes.len() + 1,
        });
        self.end = span.to;
    }

    fn extend(&mut self, node: usize, to: usize) {
        let node = &mut self.nodes[node];
        node.span.to = to;
        node.inner = Span::new(to, to);
        self.end = to;
    }

    /// Starts a node, which is stray until it's closed.
    fn start(
        &mut self,
        span: Span,
        kind: SyntaxKind,
        delimiter: Option<Delimiter>,
        target: Option<Target>,
    ) {
        self.open.push(Open {
            node: self.nodes.len(),
            kind,
            delimiter,
            from: span.to,
            target,
        });
        self.leaf(SyntaxKind::Stray, span);
    }

    /// Closes the open node at `index`, leaving those inside it stray.
    fn close(&mut self, index: Option<usize>, span: Span) {
        let Some(index) = index else {
            self.leaf(SyntaxKind::Stray, span);
            return;
        };
        self.open.truncate(index + 1);
        let open = self.open.pop().unwrap();
        let next = self.nodes.len();
        let node = &mut self.nodes[open.node];
        node.kind = open.kind;
        node.span.to = span.to;
        node.inner = Span::new(open.from, span.from);
        node.next = next;
        self.end = span.to;
        let Some(mut target) = open.target else {
            return;
        };
        if open.kind == SyntaxKind::Option {
            target.options -= 1;
        } else {
            target.groups -= 1;
        }
        let owner = &mut self.nodes[target.node];
        // An environment stays open after its arguments.
        let environment = owner.kind == SyntaxKind::Stray;
        if environment {
            self.open.last_mut().unwrap().from = span.to;
        } else {
            owner.span.to = span.to;
            owner.inner.to = span.to;
            owner.next = next;
        }
        if environment || (owner.kind == SyntaxKind::Command && target.groups > 0) {
            self.target = Some(target);
        }
    }

    /// The open math that `delimiter` closes, in the innermost group.
    fn math(&self, delimiter: Delimiter) -> Option<usize> {
        let group = self
            .open
            .iter()
            .rposition(|open| open.kind == SyntaxKind::Group)
            .map_or(0, |index| index + 1);
        self.open[group..]
            .iter()
            .rposition(|open| open.delimiter == Some(delimiter))
            .map(|index| group + index)
    }

    /// The name in `\begin{name}` or `\end{name}`.
    fn environment_name(&self, span: Span) -> Span {
        let open = (span.from..span.to)
            .find(|&index| at(self.text, index) == 123)
            .unwrap_or(span.to);
        trim(
            self.text,
            Span::new((open + 1).min(span.to), span.to.saturating_sub(1)),
        )
    }

    fn escape(&mut self, span: Span) {
        let (kind, options, groups) = match at(self.text, span.from + 1) {
            92 => (SyntaxKind::LineBreak, 1, 0),
            34 | 39 | 46 | 61 | 94 | 96 | 126 => (SyntaxKind::Accent, 0, 1),
            _ => return self.leaf(SyntaxKind::Escape, span),
        };
        self.leaf(kind, span);
        self.target = Some(Target {
            node: self.nodes.len() - 1,
            options,
            groups,
        });
    }

    fn words(&mut self, span: Span) {
        if span.from == span.to {
            return;
        }
        match self.nodes.last_mut() {
            Some(last) if last.kind == SyntaxKind::Text && last.span.to == span.from => {
                self.extend(self.nodes.len() - 1, span.to);
            }
            _ => self.leaf(SyntaxKind::Text, span),
        }
    }

    /// A verbatim body has an event for each line.
    fn verbatim(&mut self, span: Span) {
        let body = self
            .open
            .last()
            .is_some_and(|open| open.kind == SyntaxKind::Environment);
        match self.nodes.last_mut() {
            Some(last)
                if body && last.kind == SyntaxKind::Verbatim && last.span.to == span.from =>
            {
                self.extend(self.nodes.len() - 1, span.to);
            }
            _ => self.leaf(SyntaxKind::Verbatim, span),
        }
    }

    /// Covers the white space up to `to`, which has no events.
    fn white_space(&mut self, to: usize) {
        let from = self.end;
        if from >= to {
            return;
        }
        let mut breaks = (from..to).filter(|&index| match at(self.text, index) {
            10 => index == from || at(self.text, index - 1) != 13,
            13 => true,
            _ => false,
        });
        let first = breaks.next().unwrap_or(to);
        let blank = breaks.next().is_some();
        if blank {
            // TeX ends a runaway option at a blank line.
            while self.open.last().map(|open| open.kind) == Some(SyntaxKind::Option) {
                self.open.pop();
            }
            return self.leaf(SyntaxKind::Blank, Span::new(from, to));
        }
        if from < first {
            match self.nodes.last() {
                Some(last) if last.kind == SyntaxKind::Text && last.span.to == from => {
                    self.extend(self.nodes.len() - 1, first);
                }
                _ => self.leaf(SyntaxKind::Space, Span::new(from, first)),
            }
        }
        if first < to {
            self.leaf(SyntaxKind::Newline, Span::new(first, to));
        }
    }
}
