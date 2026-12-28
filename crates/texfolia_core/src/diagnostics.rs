use alloc::{collections::BTreeMap, string::String, vec::Vec};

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

pub(crate) struct SpannedDiagnostic {
    pub source: &'static str,
    pub code: &'static str,
    pub severity: RuleLevel,
    pub message: String,
    pub span: Span,
    pub fixes: Vec<SpannedFix>,
}

pub(crate) struct SpannedFix {
    pub title: String,
    pub edits: Vec<(Span, String)>,
    pub safe: bool,
}

impl SpannedDiagnostic {
    pub fn in_document<U: Unit>(
        self,
        text: &[U],
        index: &LineIndex,
        path: Option<&str>,
    ) -> Diagnostic {
        let location = index.range(text, self.span);
        self.locate(path, location, |span| Some(index.range(text, span)))
    }

    pub fn locate(
        self,
        path: Option<&str>,
        location: Location,
        locate_edit: impl Fn(Span) -> Option<Location>,
    ) -> Diagnostic {
        Diagnostic {
            source: self.source,
            code: self.code,
            severity: self.severity,
            message: self.message,
            path: path.map(String::from),
            location,
            fixes: self
                .fixes
                .into_iter()
                .filter_map(|fix| {
                    let edits = fix
                        .edits
                        .into_iter()
                        .map(|(span, text)| {
                            Some(TextEdit {
                                location: locate_edit(span)?,
                                text,
                            })
                        })
                        .collect::<Option<Vec<_>>>()?;
                    (!edits.is_empty()).then_some(Fix {
                        title: fix.title,
                        edits,
                        safe: fix.safe,
                    })
                })
                .collect(),
        }
    }
}

/// How many bytes `LineIndex` scans at most to find a column.
const UTF16_BLOCK: usize = 64;

#[derive(Clone, Default)]
pub(crate) struct LineIndex {
    // The first line starts at zero. Store only the starts of subsequent lines.
    breaks: Vec<usize>,
    // For UTF-8 text with non-ASCII bytes: the UTF-16 length of the text
    // before each multiple of `UTF16_BLOCK`, so a column costs a bounded scan
    // however long its line is. Empty for ASCII and UTF-16 text, where a
    // column is the distance from the line's start.
    utf16_blocks: Vec<usize>,
}

impl LineIndex {
    pub fn new<U: Unit>(text: &[U]) -> Self {
        let mut index = Self::default();
        Self::scan(text, 0, text.len(), &mut index.breaks);
        index.utf16_blocks = Self::utf16_blocks(text);
        index
    }

    fn scan<U: Unit>(all: &[U], mut from: usize, to: usize, breaks: &mut Vec<usize>) {
        let text = &all[..to.min(all.len())];
        loop {
            from = U::find_break(text, from);
            if from >= text.len() {
                return;
            }
            let crlf = text[from].code() == 13 && at(all, from + 1) == 10;
            from += 1 + usize::from(crlf);
            breaks.push(from);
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
        if !U::UTF16 {
            self.utf16_blocks = Self::utf16_blocks(text);
        }
    }

    fn utf16_blocks<U: Unit>(text: &[U]) -> Vec<usize> {
        if U::is_ascii_or_utf16(text) {
            return Vec::new();
        }
        let mut total = 0;
        let mut blocks = Vec::with_capacity(text.len().div_ceil(UTF16_BLOCK) + 1);
        blocks.push(0);
        blocks.extend(text.chunks(UTF16_BLOCK).map(|block| {
            total += U::utf16_len(block);
            total
        }));
        blocks
    }

    pub fn line_at(&self, offset: usize) -> usize {
        self.breaks.partition_point(|&start| start <= offset) + 1
    }

    pub fn position<U: Unit>(&self, text: &[U], offset: usize) -> (usize, usize) {
        let offset = offset.min(text.len());
        let line = self.line_at(offset);
        let start = self.start(line);
        let column = self.utf16_before(text, offset) - self.utf16_before(text, start);
        (line, column + 1)
    }

    /// The UTF-16 length of `text[..offset]`. `text` must be the text the
    /// index was built or last replaced from.
    fn utf16_before<U: Unit>(&self, text: &[U], offset: usize) -> usize {
        let blocks = &self.utf16_blocks;
        if U::UTF16 || blocks.is_empty() {
            return offset;
        }
        let block = offset / UTF16_BLOCK;
        blocks[block] + U::utf16_len(&text[block * UTF16_BLOCK..offset])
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
        let bytes = text.as_bytes();
        let start = self.start(line.min(self.lines()));
        let end = self.end(bytes, line);
        if column == 0 {
            return (start < end).then_some(start);
        }
        let before = self.utf16_before(bytes, start);
        let goal = before + column - 1;
        if goal >= self.utf16_before(bytes, end) {
            return Some(end);
        }
        let blocks = &self.utf16_blocks;
        if blocks.is_empty() {
            return Some(start + column - 1);
        }
        // Scan from the last block that starts at or before the goal.
        let block = blocks.partition_point(|&units| units <= goal) - 1;
        let mut offset = (block * UTF16_BLOCK).max(start);
        let mut units = self.utf16_before(bytes, offset);
        while offset < end {
            if bytes[offset] & 0xc0 != 0x80 {
                if units == goal {
                    return Some(offset);
                }
                if units > goal {
                    break;
                }
            }
            units += u8::utf16_len(&bytes[offset..=offset]);
            offset += 1;
        }
        // The column falls inside a surrogate pair.
        None
    }
}

/// Apply the first eligible fix for each diagnostic, in the supplied order.
/// A fix with conflicting edits is skipped as a unit.
pub fn apply_fixes(text: &str, diagnostics: &[Diagnostic], unsafe_fixes: bool) -> (String, usize) {
    if !fixable(diagnostics, unsafe_fixes) {
        return (text.into(), 0);
    }
    let index = LineIndex::new(text.as_bytes());
    apply_fixes_at(text, &index, diagnostics, unsafe_fixes)
}

/// Whether any diagnostic has an eligible fix.
pub(crate) fn fixable(diagnostics: &[Diagnostic], unsafe_fixes: bool) -> bool {
    let mut fixes = diagnostics.iter().flat_map(|diagnostic| &diagnostic.fixes);
    fixes.any(|fix| fix.safe || unsafe_fixes)
}

/// `apply_fixes` with the line index of `text`.
pub(crate) fn apply_fixes_at(
    text: &str,
    index: &LineIndex,
    diagnostics: &[Diagnostic],
    unsafe_fixes: bool,
) -> (String, usize) {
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
    // By start. None overlap, so their ends are in the same order, and a span
    // can only overlap the ones next to it.
    let mut chosen: BTreeMap<usize, (Span, &str)> = BTreeMap::new();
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
            let before = chosen.range(..=span.from).next_back();
            let after = chosen.range(span.from..).next();
            overlaps
                || before
                    .into_iter()
                    .chain(after)
                    .any(|(_, &(other, _))| span.overlaps(other))
        });
        if !edits.is_empty() && !conflicts {
            chosen.extend(edits.into_iter().map(|edit| (edit.0.from, edit)));
            applied += 1;
        }
    }
    (chosen.into_values().collect(), applied)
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

#[cfg(test)]
mod tests {
    use alloc::{string::String, vec::Vec};

    use super::{LineIndex, UTF16_BLOCK};
    use crate::Unit;

    /// The column of `offset`, scanning from the start of its line.
    fn column_by_scan(index: &LineIndex, text: &[u8], offset: usize) -> usize {
        let start = index.start(index.line_at(offset));
        u8::utf16_len(&text[start..offset]) + 1
    }

    /// The offset of `column` on `line`, walking the line's characters.
    fn offset_by_scan(index: &LineIndex, text: &str, line: usize, column: usize) -> Option<usize> {
        let start = index.start(line.min(index.lines()));
        let line_text = &text[start..index.end(text.as_bytes(), line)];
        let mut units = 1;
        for (offset, character) in line_text.char_indices() {
            if units >= column {
                return (units == column || column == 0).then_some(start + offset);
            }
            units += character.len_utf16();
        }
        (column >= units).then_some(start + line_text.len())
    }

    fn texts() -> Vec<String> {
        let mut long = String::new();
        for i in 0..400 {
            long.push_str(["a", "é", "中", "😀", "\r\n", "\n", " b"][i * 7 % 13 % 7]);
        }
        Vec::from([
            String::new(),
            String::from("plain ASCII\nsecond line\r\nthird"),
            String::from("é😀中\n"),
            "x".repeat(UTF16_BLOCK - 1) + "😀" + &"y".repeat(UTF16_BLOCK * 2),
            long.clone(),
            long.replace(['\n', '\r'], ""),
        ])
    }

    #[test]
    fn columns_match_a_scan_of_the_line() {
        for text in texts() {
            let bytes = text.as_bytes();
            let index = LineIndex::new(bytes);
            for offset in 0..=bytes.len() {
                assert_eq!(
                    index.position(bytes, offset).1,
                    column_by_scan(&index, bytes, offset),
                    "offset {offset} of {text:?}"
                );
            }
        }
    }

    #[test]
    fn offsets_match_a_walk_of_the_line() {
        for text in texts() {
            let index = LineIndex::new(text.as_bytes());
            for line in 0..=index.lines() + 1 {
                for column in 0..text.len() + 3 {
                    assert_eq!(
                        index.offset(&text, line, column),
                        offset_by_scan(&index, &text, line, column),
                        "line {line}, column {column} of {text:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn replace_rebuilds_columns() {
        let mut text = String::from("aaaa\nbbbb");
        let mut index = LineIndex::new(text.as_bytes());
        assert_eq!(index.position(text.as_bytes(), 8), (2, 4));
        text.replace_range(5..5, "😀é");
        index.replace(text.as_bytes(), crate::Span::new(5, 5), 11);
        assert_eq!(index.position(text.as_bytes(), 14), (2, 7));
    }
}
