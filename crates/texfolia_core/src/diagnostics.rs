use alloc::{string::String, vec::Vec};

use serde::{Deserialize, Serialize};

use crate::{Span, Unit, text::at};

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RuleLevel {
    Off,
    Error,
    Warning,
    Info,
    Hint,
}

impl RuleLevel {
    pub const NAMES: [&str; 5] = ["off", "error", "warning", "info", "hint"];

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Error => "error",
            Self::Warning => "warning",
            Self::Info => "info",
            Self::Hint => "hint",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "off" => Some(Self::Off),
            "error" => Some(Self::Error),
            "warning" => Some(Self::Warning),
            "info" => Some(Self::Info),
            "hint" => Some(Self::Hint),
            _ => None,
        }
    }
}

/// Formats a diagnostic as one line of command-line output:
/// `path:line:column: severity[code]: message`.
pub fn format_diagnostic(diagnostic: &Diagnostic) -> String {
    let path = diagnostic.path.as_deref().unwrap_or("<input>");
    let line = diagnostic.location.line;
    let severity = diagnostic.severity.as_str();
    let code = diagnostic.code;
    let message = &diagnostic.message;
    match diagnostic.location.column {
        Some(column) => alloc::format!("{path}:{line}:{column}: {severity}[{code}]: {message}"),
        None => alloc::format!("{path}:{line}: {severity}[{code}]: {message}"),
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub line: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_column: Option<usize>,
}

impl Location {
    pub fn line(line: usize) -> Self {
        Self {
            line,
            column: None,
            end_line: None,
            end_column: None,
        }
    }
}

/// A problem serialized according to packages/latex/schemas/diagnostic.schema.json.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Diagnostic {
    pub source: &'static str,
    pub code: &'static str,
    pub severity: RuleLevel,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(flatten)]
    pub location: Location,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fixes: Vec<Fix>,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Fix {
    pub title: String,
    pub edits: Vec<TextEdit>,
    pub safe: bool,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct TextEdit {
    #[serde(flatten)]
    pub location: Location,
    pub text: String,
}

#[derive(Clone, Default)]
pub(crate) struct LineIndex {
    // The first line starts at zero. Store only the starts of subsequent lines.
    breaks: Vec<usize>,
}

impl LineIndex {
    pub fn new<U: Unit>(text: &[U]) -> Self {
        let mut index = Self::default();
        Self::scan(text, 0, text.len(), &mut index.breaks);
        index
    }

    fn scan<U: Unit>(text: &[U], mut from: usize, to: usize, breaks: &mut Vec<usize>) {
        while from < to {
            match at(text, from) {
                13 if at(text, from + 1) == 10 => {
                    from += 2;
                    breaks.push(from);
                }
                10 | 13 => {
                    from += 1;
                    breaks.push(from);
                }
                _ => from += 1,
            }
        }
    }

    pub fn replace<U: Unit>(&mut self, text: &[U], old: Span, new_end: usize) {
        let start = old.from.saturating_sub(1);
        let first = self.breaks.partition_point(|&offset| offset <= start);
        let last = self
            .breaks
            .partition_point(|&offset| offset <= old.to.saturating_add(1));
        for offset in &mut self.breaks[last..] {
            *offset = *offset - old.to + new_end;
        }
        let mut updated = Vec::new();
        // Include the adjacent units, since changing either half of CRLF changes the line index.
        Self::scan(
            text,
            start,
            new_end.saturating_add(1).min(text.len()),
            &mut updated,
        );
        if let Some(&suffix) = self.breaks.get(last) {
            updated.retain(|&offset| offset < suffix);
        }
        self.breaks.splice(first..last, updated);
    }

    pub fn line_at(&self, offset: usize) -> usize {
        self.breaks.partition_point(|&start| start <= offset) + 1
    }

    pub fn position<U: Unit>(&self, text: &[U], offset: usize) -> (usize, usize) {
        let offset = offset.min(text.len());
        let line = self.line_at(offset);
        (line, U::utf16_len(&text[self.start(line)..offset]) + 1)
    }

    pub fn range<U: Unit>(&self, text: &[U], span: Span) -> Location {
        let (line, column) = self.position(text, span.from);
        let (end_line, end_column) = self.position(text, span.to);
        Location {
            line,
            column: Some(column),
            end_line: Some(end_line),
            end_column: Some(end_column),
        }
    }

    pub fn lines(&self) -> usize {
        self.breaks.len() + 1
    }

    pub fn start(&self, line: usize) -> usize {
        if line < 2 {
            0
        } else {
            self.breaks[(line - 2).min(self.breaks.len() - 1)]
        }
    }

    pub fn end<U: Unit>(&self, text: &[U], line: usize) -> usize {
        match self.breaks.get(line.saturating_sub(1)) {
            Some(&offset)
                if offset >= 2 && at(text, offset - 2) == 13 && at(text, offset - 1) == 10 =>
            {
                offset - 2
            }
            Some(&offset) => offset - 1,
            None => text.len(),
        }
    }

    pub(crate) fn offset(&self, text: &str, line: usize, column: usize) -> Option<usize> {
        let start = self.start(line.min(self.lines()));
        let line_text = &text[start..self.end(text.as_bytes(), line)];
        let mut units = 1;
        for (offset, character) in line_text.char_indices() {
            if units >= column {
                return (units == column || column == 0).then_some(start + offset);
            }
            units += character.len_utf16();
        }
        (column >= units).then_some(start + line_text.len())
    }
}

/// Apply the first eligible fix for each diagnostic, in the supplied order.
/// A fix with conflicting edits is skipped as a unit.
pub fn apply_fixes(text: &str, diagnostics: &[Diagnostic], unsafe_fixes: bool) -> (String, usize) {
    let index = LineIndex::new(text.as_bytes());
    let (chosen, applied) = choose_fixes(diagnostics, unsafe_fixes, |location| {
        let from = index.offset(text, location.line, location.column?)?;
        let to = index.offset(text, location.end_line?, location.end_column?)?;
        (from <= to).then_some(Span::new(from, to))
    });
    let mut output = String::with_capacity(text.len());
    let mut from = 0;
    for (span, replacement) in chosen {
        output.push_str(&text[from..span.from]);
        output.push_str(replacement);
        from = span.to;
    }
    output.push_str(&text[from..]);
    (output, applied)
}

/// The first eligible fix of each diagnostic, in the supplied order, as edits
/// sorted by position, and how many fixes they come from. A fix whose edits
/// overlap each other or an edit already chosen is skipped as a unit, and so
/// is one with an edit `span` can't place.
pub(crate) fn choose_fixes(
    diagnostics: &[Diagnostic],
    unsafe_fixes: bool,
    span: impl Fn(&Location) -> Option<Span>,
) -> (Vec<(Span, &str)>, usize) {
    let mut chosen: Vec<(Span, &str)> = Vec::new();
    let mut applied = 0;
    for diagnostic in diagnostics {
        let Some(fix) = diagnostic.fixes.iter().find(|fix| fix.safe || unsafe_fixes) else {
            continue;
        };
        let edits: Option<Vec<_>> = fix
            .edits
            .iter()
            .map(|edit| Some((span(&edit.location)?, edit.text.as_str())))
            .collect();
        let Some(mut edits) = edits else { continue };
        let mut previous = None;
        edits.sort_unstable_by_key(|(span, _)| span.from);
        let conflicts = edits.iter().any(|&(span, _)| {
            let overlaps = previous
                .replace(span)
                .is_some_and(|other| span.overlaps(other));
            overlaps || chosen.iter().any(|&(other, _)| span.overlaps(other))
        });
        if !edits.is_empty() && !conflicts {
            chosen.extend(edits);
            applied += 1;
        }
    }
    chosen.sort_unstable_by_key(|(span, _)| span.from);
    (chosen, applied)
}

/// Sorts diagnostics into source order: by line, column, then rule code.
pub fn sort_diagnostics(diagnostics: &mut [Diagnostic]) {
    diagnostics.sort_by(|a, b| {
        a.location
            .line
            .cmp(&b.location.line)
            .then_with(|| {
                a.location
                    .column
                    .unwrap_or(0)
                    .cmp(&b.location.column.unwrap_or(0))
            })
            .then_with(|| a.code.cmp(b.code))
    });
}
