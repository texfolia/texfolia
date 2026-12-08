use alloc::{collections::BTreeSet, format, string::String, vec, vec::Vec};

use crate::{
    Diagnostic, Fix, LintOptions, RuleLevel, Span, TextEdit, Unit,
    diagnostics::LineIndex,
    document::UNUSED_SUPPRESSION,
    scanner::{Change, trim},
    text::{at, is_js_line_terminator, is_js_space, starts_with},
};

#[derive(Clone, Copy, Eq, PartialEq)]
enum Kind {
    Line,
    File,
    Start,
    End,
}

/// A `% texfolia-ignore` comment, read from its own text alone, so the
/// document reads it once and keeps it until an edit reaches it.
pub(crate) struct Directive {
    kind: Kind,
    span: Span,
    codes: Vec<String>,
    head: Span,
    reason: Span,
}

/// A directive placed in the document: the lines it covers depend on the
/// text before it.
struct Suppression<'a> {
    directive: &'a Directive,
    first: usize,
    last: usize,
    own_line: bool,
    line: usize,
    used: BTreeSet<&'static str>,
    end: Option<usize>,
}

impl Directive {
    pub(crate) fn read<U: Unit>(text: &[U], span: Span) -> Option<Self> {
        read(text, span)
    }

    /// Moves the directive's ranges past an edit before it.
    pub(crate) fn remap(&mut self, change: Change) -> Option<()> {
        self.span = change.span(self.span)?;
        self.head = change.span(self.head)?;
        self.reason = change.span(self.reason)?;
        Some(())
    }

    fn place<U: Unit>(&self, text: &[U], index: &LineIndex) -> Suppression<'_> {
        let (line, _) = index.position(text, self.span.from);
        let own_line = {
            let prefix = trim(text, Span::new(index.start(line), self.span.from));
            prefix.from == prefix.to
        };
        let (first, last) = match self.kind {
            Kind::Line if own_line => (line + 1, line + 1),
            Kind::File => (1, usize::MAX),
            Kind::Start => (line, usize::MAX),
            _ => (line, line),
        };
        Suppression {
            directive: self,
            first,
            last,
            own_line,
            line,
            used: BTreeSet::new(),
            end: None,
        }
    }
}

fn read<U: Unit>(text: &[U], span: Span) -> Option<Directive> {
    let span = trim(text, span);
    let mut at = span.from + 1;
    while crate::text::at(text, at) == 37 {
        at += 1;
    }
    while matches!(crate::text::at(text, at), 9 | 32) {
        at += 1;
    }
    at += b"texfolia-ignore".len();
    let (kind, suffix) = [
        (Kind::File, b"-file".as_slice()),
        (Kind::Start, b"-start"),
        (Kind::End, b"-end"),
    ]
    .into_iter()
    .find(|(_, suffix)| starts_with(text, at, suffix))
    .unwrap_or((Kind::Line, b""));
    at += suffix.len();
    if at < span.to && !U::bmp_at(text, at).is_some_and(|c| is_js_space(c) || c == 44 || c == 58) {
        return None;
    }
    let head = Span::new(span.from, at);
    let split = U::find(&text[..span.to], b':', at).unwrap_or(span.to);
    let reason = Span::new(split, span.to);
    let reason_text = U::to_string(&text[split..span.to]);
    if reason_text
        .chars()
        .any(|c| is_js_line_terminator(u32::from(c)))
    {
        return None;
    }
    let codes = U::to_string(&text[at..split])
        .split(|c| c == ',' || is_js_space(u32::from(c)))
        .filter(|code| !code.is_empty())
        .map(String::from)
        .collect();
    Some(Directive {
        kind,
        span,
        codes,
        head,
        reason,
    })
}

pub(crate) fn apply<'a, U: Unit>(
    text: &[U],
    index: &LineIndex,
    directives: impl Iterator<Item = &'a Directive>,
    mut diagnostics: Vec<Diagnostic>,
    options: LintOptions<'_>,
) -> Vec<Diagnostic> {
    let mut suppressions: Vec<_> = directives
        .map(|directive| directive.place(text, index))
        .collect();
    let mut starts: Vec<usize> = Vec::new();
    for current in 0..suppressions.len() {
        match suppressions[current].directive.kind {
            Kind::Start => starts.push(current),
            Kind::End => {
                if let Some(start) = starts.pop() {
                    suppressions[start].last = suppressions[current].line;
                    suppressions[start].end = Some(current);
                }
            }
            _ => {}
        }
    }
    diagnostics.retain(|diagnostic| {
        let mut covered = false;
        for suppression in &mut suppressions {
            let directive = suppression.directive;
            if directive.kind != Kind::End
                && (suppression.first..=suppression.last).contains(&diagnostic.location.line)
                && (directive.codes.is_empty()
                    || directive.codes.iter().any(|code| code == diagnostic.code))
            {
                suppression.used.insert(diagnostic.code);
                covered = true;
            }
        }
        !covered
    });
    let level = options.level(UNUSED_SUPPRESSION);
    if level != RuleLevel::Off {
        diagnostics.extend(suppressions.iter().filter_map(|suppression| {
            unused(text, index, suppression, &suppressions, level, options)
        }));
    }
    diagnostics.sort_by(|a, b| {
        (a.location.line, a.location.column, a.code).cmp(&(
            b.location.line,
            b.location.column,
            b.code,
        ))
    });
    diagnostics
}

fn unused<U: Unit>(
    text: &[U],
    index: &LineIndex,
    suppression: &Suppression,
    suppressions: &[Suppression],
    severity: RuleLevel,
    options: LintOptions<'_>,
) -> Option<Diagnostic> {
    let directive = suppression.directive;
    if directive.kind == Kind::End {
        return None;
    }
    let mut unknown = Vec::new();
    let mut unused = Vec::new();
    let mut kept = Vec::new();
    for code in &directive.codes {
        if crate::rules::Rule::from_code(code).is_none() {
            unknown.push(format!("“{code}”"));
        } else if options.level(code) != RuleLevel::Off && !suppression.used.contains(code.as_str())
        {
            unused.push(format!("“{code}”"));
        } else {
            kept.push(code.as_str());
        }
    }
    let message = if directive.codes.is_empty() && suppression.used.is_empty() {
        "This suppression covers no problems".into()
    } else {
        match (unknown.is_empty(), unused.is_empty()) {
            (true, true) => return None,
            (false, true) => format!("No rule is named {}", unknown.join(", ")),
            (true, false) => format!(
                "This suppression of {} covers no problems",
                unused.join(", ")
            ),
            (false, false) => format!(
                "No rule is named {} and {} covers no problems",
                unknown.join(", "),
                unused.join(", ")
            ),
        }
    };
    let edit = |span, replacement| TextEdit {
        location: index.range(text, span),
        text: replacement,
    };
    let fix = if kept.is_empty() {
        let mut edits = vec![edit(removal(text, index, suppression), String::new())];
        if let Some(end) = suppression.end {
            edits.push(edit(
                removal(text, index, &suppressions[end]),
                String::new(),
            ));
        }
        Fix {
            title: "Remove the suppression".into(),
            edits,
            safe: true,
        }
    } else {
        let head = U::to_string(&text[directive.head.from..directive.head.to]);
        let reason = U::to_string(&text[directive.reason.from..directive.reason.to]);
        Fix {
            title: "Remove the codes that cover nothing".into(),
            safe: true,
            edits: vec![edit(
                directive.span,
                format!("{head} {}{reason}", kept.join(" ")),
            )],
        }
    };
    Some(Diagnostic {
        source: "lint",
        code: UNUSED_SUPPRESSION,
        severity,
        message,
        path: options.path.map(String::from),
        location: index.range(text, directive.span),
        fixes: vec![fix],
    })
}

fn removal<U: Unit>(text: &[U], index: &LineIndex, suppression: &Suppression) -> Span {
    let line = suppression.line;
    if !suppression.own_line {
        let span = suppression.directive.span;
        let mut from = span.from;
        while from > 0 && matches!(at(text, from - 1), 9 | 32) {
            from -= 1;
        }
        Span::new(from, span.to)
    } else if line < index.lines() {
        Span::new(index.start(line), index.start(line + 1))
    } else {
        Span::new(
            if line > 1 {
                index.end(text, line - 1)
            } else {
                0
            },
            index.end(text, line),
        )
    }
}
