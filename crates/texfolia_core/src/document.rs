use alloc::{
    collections::BTreeMap,
    format,
    string::{String, ToString},
    vec,
    vec::Vec,
};
use core::mem;

use serde::Serialize;

use crate::{
    Diagnostic, Event, Location, RuleLevel, Span, Unit,
    diagnostics::{
        LineIndex, SpannedDiagnostic, SpannedFix, apply_fixes_at, choose_fixes, fixable,
        sort_diagnostics,
    },
    messages,
    rules::Rule,
    scanner::{Change, Delimiter, Keep, Problem, ProblemKind, Scanner, State},
    suppressions::{self, Directive},
    symbols::{ChunkSymbols, extract_chunk_symbols},
    text::{is_js_space, is_word},
};

const CHECKPOINT_INTERVAL: usize = 1024;

pub(crate) const UNUSED_SUPPRESSION: &str = "unused-suppression";

#[derive(Clone, Copy, Default)]
pub struct LintOptions<'a> {
    pub rules: Option<&'a BTreeMap<String, RuleLevel>>,
    pub path: Option<&'a str>,
}

impl LintOptions<'_> {
    /// A rule's level: the configured one, or its default.
    pub(crate) fn level(self, code: &str) -> RuleLevel {
        if let Some(level) = self.rules.and_then(|rules| rules.get(code)) {
            return *level;
        }
        Rule::from_code(code).map_or(RuleLevel::Off, |rule| rule.meta().level)
    }

    /// A known rule's level, without looking the rule up by its code.
    pub(crate) fn rule_level(self, rule: Rule) -> RuleLevel {
        match self.rules {
            Some(rules) if !rules.is_empty() => {
                rules.get(rule.code()).copied().unwrap_or(rule.meta().level)
            }
            _ => rule.meta().level,
        }
    }
}

pub(crate) struct Chunk {
    pub(crate) start: usize,
    state: State,
    pub(crate) events: Vec<Event>,
    problems: Vec<Problem>,
    /// `% texfolia-ignore` comments, read once when the chunk is scanned.
    directives: Vec<Directive>,
    diagnostics: Option<ChunkDiagnostics>,
    syntax_diagnostics: Option<ChunkDiagnostics>,
    /// Cached symbols extracted from this chunk's events, with chunk-relative offsets.
    pub(crate) symbols: ChunkSymbols,
}

impl Chunk {
    fn new(start: usize, state: State) -> Self {
        Self {
            start,
            state,
            events: Vec::new(),
            problems: Vec::new(),
            directives: Vec::new(),
            diagnostics: None,
            syntax_diagnostics: None,
            symbols: ChunkSymbols::default(),
        }
    }

    fn capture<U: Unit>(&mut self, text: &[U], scanner: &mut Scanner<U>) {
        // Copied out, so the scanner's buffers don't grow again for each chunk
        // and chunks keep no spare capacity.
        self.events = scanner.events.as_slice().into();
        self.problems = scanner.problems.as_slice().into();
        scanner.events.clear();
        scanner.problems.clear();
        self.directives = scanner
            .comments
            .drain(..)
            .filter_map(|span| Directive::read(text, span))
            .collect();
        self.symbols = if scanner.keep.events {
            extract_chunk_symbols(text, self.start, &self.events)
        } else {
            ChunkSymbols::default()
        };
    }

    fn remap(&mut self, change: Change) {
        self.start = change.suffix(self.start);
        self.state.remap(change).expect("reused checkpoint state");
        for problem in &mut self.problems {
            problem.remap(change).expect("reused problem");
        }
        for directive in &mut self.directives {
            directive.remap(change).expect("reused directive");
        }
    }
}

struct ChunkDiagnostics {
    /// Checkpoints start a line, so reused diagnostics only need a line shift.
    first_line: usize,
    entries: Vec<ChunkDiagnostic>,
}

enum ChunkDiagnostic {
    Local(Diagnostic),
    /// Index of a problem whose message, fix, or position can depend on other chunks.
    Other(usize),
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct InvalidEdit;

/// An editable LaTeX document. Pass bytes for native offsets or UTF-16 units for
/// editor offsets. Diagnostic columns use UTF-16 in both cases.
pub struct Document<U> {
    text: Vec<U>,
    pub(crate) lines: LineIndex,
    pub(crate) chunks: Vec<Chunk>,
    scanned: usize,
    keep: Keep,
    diagnostic_rules: BTreeMap<String, RuleLevel>,
}

impl<U: Unit> Document<U> {
    /// Retain the parser's event stream as well as diagnostics.
    pub fn new(text: Vec<U>) -> Self {
        Self::parse(text, Keep::ALL)
    }

    /// Keep only the output needed by lint and syntax checks.
    pub fn for_lint(text: Vec<U>) -> Self {
        Self::parse(text, Keep::PROBLEMS)
    }

    /// Keep only the parser's event stream, for the syntax tree, prose and
    /// symbols. The lint rules don't run, so of its diagnostics only
    /// `syntax_diagnostics` is complete.
    pub fn for_syntax(text: Vec<U>) -> Self {
        Self::parse(text, Keep::EVENTS)
    }

    fn parse(text: Vec<U>, keep: Keep) -> Self {
        let lines = LineIndex::new(&text);
        let (chunks, scanned, _) = scan(&text, 0, State::default(), &[], None, keep);
        Self {
            text,
            lines,
            chunks,
            scanned,
            keep,
            diagnostic_rules: BTreeMap::new(),
        }
    }

    pub fn text(&self) -> &[U] {
        &self.text
    }

    /// The offset of a zero-based line and column, as editors count them. A
    /// column past the end of its line is the line's end, and a line past the
    /// last one is the end of the text.
    pub fn offset_at(&self, line: usize, column: usize) -> usize {
        if line >= self.lines.lines() {
            return self.text.len();
        }
        let start = self.lines.start(line + 1);
        let end = self.lines.end(&self.text, line + 1);
        start + column.min(end - start)
    }

    pub fn scanned_units(&self) -> usize {
        self.scanned
    }

    pub fn events(&self) -> impl Iterator<Item = Event> + '_ {
        self.chunks.iter().flat_map(|chunk| {
            chunk.events.iter().map(|event| Event {
                span: event.span.offset(chunk.start),
                ..*event
            })
        })
    }

    /// Replace `span` and reparse from a preceding line break through the
    /// first matching parser state after the edit.
    pub fn replace(&mut self, span: Span, replacement: &[U]) -> Result<(), InvalidEdit> {
        if span.from > span.to || span.to > self.text.len() {
            return Err(InvalidEdit);
        }
        if self.text[span.from..span.to] == *replacement {
            self.scanned = 0;
            return Ok(());
        }
        let change = Change {
            old: span,
            new_end: span.from + replacement.len(),
        };
        let restart = self
            .chunks
            .partition_point(|chunk| chunk.start < span.from)
            .saturating_sub(1);
        self.text
            .splice(span.from..span.to, replacement.iter().copied());
        self.lines.replace(&self.text, span, change.new_end);
        let old = &self.chunks[restart..];
        let (updated, scanned, reused) = scan(
            &self.text,
            old[0].start,
            old[0].state.clone(),
            old,
            Some(change),
            self.keep,
        );
        self.scanned = scanned;
        if let Some(index) = reused {
            let index = restart + index;
            for chunk in &mut self.chunks[index..] {
                chunk.remap(change);
            }
            self.chunks.splice(restart..index, updated);
        } else {
            self.chunks.truncate(restart);
            self.chunks.extend(updated);
        }
        if self.keep.events {
            // Re-extract symbols for any preceding chunk whose symbol scan read
            // into or up to the edited region (e.g. a multi-line \section{...}).
            for chunk in &mut self.chunks[..restart] {
                if chunk.start + chunk.symbols.read_rel >= span.from {
                    chunk.symbols = extract_chunk_symbols(&self.text, chunk.start, &chunk.events);
                }
            }
        }
        Ok(())
    }

    pub fn syntax_diagnostics(&self, options: LintOptions<'_>) -> Vec<Diagnostic> {
        self.chunks
            .iter()
            .flat_map(|chunk| &chunk.problems)
            .filter(|problem| problem.source() == "syntax")
            .filter_map(|problem| problem.diagnostic(&self.text, &self.lines, options))
            .collect()
    }

    pub fn diagnostics(&self, options: LintOptions<'_>) -> Vec<Diagnostic> {
        let diagnostics = self
            .chunks
            .iter()
            .flat_map(|chunk| &chunk.problems)
            .filter_map(|problem| problem.diagnostic(&self.text, &self.lines, options))
            .collect();
        self.apply_suppressions(diagnostics, options)
    }

    /// Reuse diagnostics from unchanged parser chunks across editor updates.
    pub fn incremental_diagnostics(&mut self, options: LintOptions<'_>) -> Vec<Diagnostic> {
        let diagnostics = self.cached_diagnostics(options, false);
        self.apply_suppressions(diagnostics, options)
    }

    /// Reuse syntax diagnostics from unchanged parser chunks across editor updates.
    pub fn incremental_syntax_diagnostics(&mut self, options: LintOptions<'_>) -> Vec<Diagnostic> {
        self.cached_diagnostics(options, true)
    }

    fn cached_diagnostics(
        &mut self,
        options: LintOptions<'_>,
        syntax_only: bool,
    ) -> Vec<Diagnostic> {
        if options
            .rules
            .map_or(!self.diagnostic_rules.is_empty(), |rules| {
                *rules != self.diagnostic_rules
            })
        {
            self.diagnostic_rules = options.rules.cloned().unwrap_or_default();
            for chunk in &mut self.chunks {
                chunk.diagnostics = None;
                chunk.syntax_diagnostics = None;
            }
        }

        let mut result = Vec::new();
        let mut chunks = self.chunks.iter_mut().peekable();
        let text = &self.text;
        let lines = &self.lines;
        let cache_options = LintOptions {
            path: None,
            ..options
        };
        while let Some(chunk) = chunks.next() {
            if chunk.problems.is_empty() {
                continue;
            }
            let end = chunks.peek().map_or(text.len(), |next| next.start);
            let first_line = lines.line_at(chunk.start);
            let cache = if syntax_only {
                &mut chunk.syntax_diagnostics
            } else {
                &mut chunk.diagnostics
            };
            let cached = cache.get_or_insert_with(|| ChunkDiagnostics {
                first_line,
                entries: chunk
                    .problems
                    .iter()
                    .enumerate()
                    .filter(|(_, problem)| !syntax_only || problem.source() == "syntax")
                    .filter_map(|(index, problem)| {
                        if problem.is_local(Span::new(chunk.start, end)) {
                            problem
                                .diagnostic(text, lines, cache_options)
                                .map(ChunkDiagnostic::Local)
                        } else if options.rule_level(problem.rule()) != RuleLevel::Off {
                            Some(ChunkDiagnostic::Other(index))
                        } else {
                            None
                        }
                    })
                    .collect(),
            });
            result.extend(cached.entries.iter().filter_map(|entry| match entry {
                ChunkDiagnostic::Local(diagnostic) => {
                    let mut diagnostic = diagnostic.clone();
                    let shift = |location: &mut Location| {
                        location.line = location.line - cached.first_line + first_line;
                        location.end_line = location
                            .end_line
                            .map(|line| line - cached.first_line + first_line);
                    };
                    shift(&mut diagnostic.location);
                    for edit in diagnostic.fixes.iter_mut().flat_map(|fix| &mut fix.edits) {
                        shift(&mut edit.location);
                    }
                    diagnostic.path = options.path.map(String::from);
                    Some(diagnostic)
                }
                ChunkDiagnostic::Other(index) => {
                    chunk.problems[*index].diagnostic(text, lines, options)
                }
            }));
        }
        result
    }

    fn apply_suppressions(
        &self,
        diagnostics: Vec<Diagnostic>,
        options: LintOptions<'_>,
    ) -> Vec<Diagnostic> {
        let mut diagnostics = suppressions::apply(
            &self.text,
            &self.lines,
            self.chunks.iter().flat_map(|chunk| &chunk.directives),
            diagnostics,
            options,
            |diagnostic| (diagnostic.location.line, diagnostic.code),
            |diagnostic| diagnostic.in_document(&self.text, &self.lines, options.path),
        );
        sort_diagnostics(&mut diagnostics);
        diagnostics
    }
}

impl Document<u8> {
    pub(crate) fn spanned_diagnostics(
        text: &str,
        options: LintOptions<'_>,
    ) -> Vec<SpannedDiagnostic> {
        let document = Self::for_lint(text.as_bytes().to_vec());
        let diagnostics = document
            .chunks
            .iter()
            .flat_map(|chunk| &chunk.problems)
            .filter_map(|problem| {
                problem.spanned_diagnostic(text.as_bytes(), &document.lines, options)
            })
            .collect();
        let mut diagnostics = suppressions::apply(
            text.as_bytes(),
            &document.lines,
            document.chunks.iter().flat_map(|chunk| &chunk.directives),
            diagnostics,
            options,
            |diagnostic| {
                (
                    document.lines.line_at(diagnostic.span.from.min(text.len())),
                    diagnostic.code,
                )
            },
            |diagnostic| diagnostic,
        );
        // An offset inside a UTF-8 character has the same column as its end.
        diagnostics.sort_by_key(|diagnostic| {
            (
                text.ceil_char_boundary(diagnostic.span.from),
                diagnostic.code,
            )
        });
        diagnostics
    }
}

impl Document<u16> {
    /// Convert a 1-based UTF-16 `Location` in this document back to UTF-16 code unit offsets.
    pub fn location_span(&self, location: &Location) -> Span {
        let from = match location.column {
            Some(column) => self
                .lines
                .start(location.line)
                .saturating_add(column.saturating_sub(1))
                .min(self.text.len()),
            None => self.lines.start(location.line).min(self.text.len()),
        };
        let end_line = location.end_line.unwrap_or(location.line);
        let to = match (location.column, location.end_column) {
            (Some(_), Some(end_column)) => self
                .lines
                .start(end_line)
                .saturating_add(end_column.saturating_sub(1))
                .min(self.text.len()),
            _ => self.lines.end(&self.text, end_line).min(self.text.len()),
        };
        Span::new(from, to.max(from))
    }

    /// The edits that apply the first eligible fix of each problem, in UTF-16
    /// offsets sorted by position, as one change: an editor's "Fix all".
    /// Overlapping fixes are left for the next time.
    pub fn fix_edits(&self, options: LintOptions<'_>, unsafe_fixes: bool) -> Vec<(Span, String)> {
        let diagnostics = self.diagnostics(options);
        let (chosen, _) = choose_fixes(&diagnostics, unsafe_fixes, |location| {
            location.column?;
            location.end_line?;
            location.end_column?;
            Some(self.location_span(location))
        });
        chosen
            .into_iter()
            .map(|(span, text)| (span, text.into()))
            .collect()
    }
}

fn scan<U: Unit>(
    text: &[U],
    start: usize,
    state: State,
    old: &[Chunk],
    change: Option<Change>,
    keep: Keep,
) -> (Vec<Chunk>, usize, Option<usize>) {
    let mut chunks = Vec::new();
    let mut current = Chunk::new(start, state.clone());
    let mut scanner = Scanner::new(text, state, start, keep);
    let mut candidate = change.map_or(0, |change| {
        old.partition_point(|chunk| chunk.start <= start || chunk.start < change.old.to)
    });
    let mut reused = None;
    let end = scanner.run(start, |scanner, offset| {
        let mut old_checkpoint = false;
        if let Some(change) = change.filter(|change| offset >= change.new_end) {
            while old
                .get(candidate)
                .is_some_and(|chunk| change.suffix(chunk.start) < offset)
            {
                candidate += 1;
            }
            if let Some(previous) = old
                .get(candidate)
                .filter(|chunk| change.suffix(chunk.start) == offset)
            {
                old_checkpoint = true;
                let mut mapped = previous.state.clone();
                if mapped.remap(change).is_some() && mapped == scanner.state {
                    reused = Some(candidate);
                    return true;
                }
                candidate += 1;
            }
        }
        let stride = CHECKPOINT_INTERVAL.max(scanner.state.checkpoint_cost());
        if offset - current.start >= stride || (old_checkpoint && stride == CHECKPOINT_INTERVAL) {
            current.capture(text, scanner);
            chunks.push(mem::replace(
                &mut current,
                Chunk::new(offset, scanner.state.clone()),
            ));
            scanner.base = offset;
        }
        false
    });
    if reused.is_none() {
        scanner.finish();
    }
    current.capture(text, &mut scanner);
    chunks.push(current);
    (chunks, end - start, reused)
}

pub fn check_syntax(text: &str, options: LintOptions<'_>) -> Vec<Diagnostic> {
    Document::for_lint(text.as_bytes().to_vec()).syntax_diagnostics(options)
}

pub fn lint(text: &str, options: LintOptions<'_>) -> Vec<Diagnostic> {
    Document::for_lint(text.as_bytes().to_vec()).diagnostics(options)
}

/// A document after its fixes, and the problems left in it.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct FixRun {
    pub output: String,
    /// How many fixes were applied.
    pub fixed: usize,
    /// The problems in `output`, in source order.
    pub diagnostics: Vec<Diagnostic>,
}

/// Lints and applies fixes until none apply, at most ten rounds: one fix can
/// reveal another, and overlapping fixes wait for the next round. Unsafe fixes
/// apply only with `unsafe_fixes`.
pub fn fix(text: &str, options: LintOptions<'_>, unsafe_fixes: bool) -> FixRun {
    let mut output = text.to_string();
    let mut fixed = 0;
    let mut document = Document::for_lint(output.as_bytes().to_vec());
    let mut diagnostics = document.diagnostics(options);
    for _ in 0..10 {
        if !fixable(&diagnostics, unsafe_fixes) {
            break;
        }
        let (next, applied) = apply_fixes_at(&output, &document.lines, &diagnostics, unsafe_fixes);
        if applied == 0 || next == output {
            break;
        }
        output = next;
        fixed += applied;
        document = Document::for_lint(output.as_bytes().to_vec());
        diagnostics = document.diagnostics(options);
    }
    FixRun {
        output,
        fixed,
        diagnostics,
    }
}

impl Problem {
    fn is_local(self, chunk: Span) -> bool {
        use crate::scanner::lint::{FONT_GROUP, PUNCTUATION_INLINE, SCRIPT_PARENTHESIS};
        let within = |span: Span| span.from >= chunk.from && span.to < chunk.to;
        // Local messages and edits are computed from these spans (or the next
        // character, for ellipses and spaces before punctuation). These fixes
        // search farther through the document, including when no fix is found.
        within(self.span)
            && within(self.aux)
            && match self.kind {
                ProblemKind::NonbreakingSpace { command } => within(command),
                ProblemKind::UnexpectedEnvironment(_)
                | ProblemKind::MismatchedEnvironment { .. }
                | ProblemKind::UnclosedEnvironment(_) => false,
                ProblemKind::Lint(Rule::ScriptBraces, SCRIPT_PARENTHESIS) => false,
                ProblemKind::Lint(Rule::DeprecatedFontCommand, variant) => {
                    variant & FONT_GROUP == 0
                }
                ProblemKind::Lint(Rule::MathPunctuation, variant) => variant == PUNCTUATION_INLINE,
                _ => true,
            }
    }

    fn rule(self) -> Rule {
        use ProblemKind::*;
        match self.kind {
            UnexpectedEnvironment(_) | MismatchedEnvironment { .. } | UnclosedEnvironment(_) => {
                Rule::UnmatchedEnvironment
            }
            UnexpectedBrace | UnclosedBrace => Rule::UnmatchedBrace,
            UnclosedMath(_) | NestedMath { .. } | UnexpectedMath(_) | MismatchedMath { .. } => {
                Rule::UnmatchedMath
            }
            Ellipsis => Rule::Ellipsis,
            MathOperator => Rule::MathOperator,
            NonbreakingSpace { .. } => Rule::NonbreakingSpace,
            Lint(rule, _) => rule,
        }
    }

    fn source(self) -> &'static str {
        match self.kind {
            ProblemKind::Ellipsis
            | ProblemKind::MathOperator
            | ProblemKind::NonbreakingSpace { .. }
            | ProblemKind::Lint(..) => "lint",
            _ => "syntax",
        }
    }

    fn diagnostic<U: Unit>(
        self,
        text: &[U],
        index: &LineIndex,
        options: LintOptions<'_>,
    ) -> Option<Diagnostic> {
        self.spanned_diagnostic(text, index, options)
            .map(|diagnostic| diagnostic.in_document(text, index, options.path))
    }

    fn spanned_diagnostic<U: Unit>(
        self,
        text: &[U],
        index: &LineIndex,
        options: LintOptions<'_>,
    ) -> Option<SpannedDiagnostic> {
        use ProblemKind::*;

        let rule = self.rule();
        let code = rule.code();
        let severity = options.rule_level(rule);
        if severity == RuleLevel::Off {
            return None;
        }
        let source = self.source();
        let slice = |span: Span| U::to_string(&text[span.from..span.to]);
        let fix = |title: String, span, replacement: &str| {
            vec![SpannedFix {
                title,
                safe: true,
                edits: vec![(span, replacement.into())],
            }]
        };
        let mut fixes = Vec::new();
        let message = match self.kind {
            UnexpectedEnvironment(name) => format!(
                r"Unexpected \end{{{}}} without matching \begin",
                slice(name)
            ),
            MismatchedEnvironment { found, expected } => format!(
                r"Mismatched \end{{{}}}; expected \end{{{}}}",
                slice(found),
                slice(expected)
            ),
            UnclosedEnvironment(name) => format!("Unclosed environment “{}”", slice(name)),
            UnexpectedBrace => "Unmatched closing brace “}”".into(),
            UnclosedBrace => "Unclosed brace “{”".into(),
            UnclosedMath(delimiter) => format!("Unclosed math delimiter {}", delimiter.open()),
            NestedMath { found, expected } => format!(
                "Nested math delimiter {} inside unclosed {}",
                found.open(),
                expected.open()
            ),
            UnexpectedMath(delimiter) => {
                format!("Unexpected closing math delimiter {}", delimiter.close())
            }
            MismatchedMath { found, expected }
                if matches!(found, Delimiter::Dollar | Delimiter::DoubleDollar) =>
            {
                format!(
                    "Mismatched math delimiter: expected {}, found {}",
                    expected.open(),
                    found.close()
                )
            }
            MismatchedMath { found, expected } => format!(
                "Mismatched math delimiter: expected closing for {}, found {}",
                expected.open(),
                found.close()
            ),
            Ellipsis => {
                let followed_by_word =
                    U::bmp_at(text, self.span.to).is_some_and(|c| is_word(c) || is_js_space(c));
                fixes = fix(
                    r"Use \dots".into(),
                    self.span,
                    if followed_by_word {
                        r"\dots{}"
                    } else {
                        r"\dots"
                    },
                );
                r"Use \dots for an ellipsis; three periods are spaced too tightly".into()
            }
            MathOperator => {
                let operator = slice(self.span);
                fixes = fix(
                    format!(r"Use \{operator}"),
                    Span::new(self.span.from, self.span.from),
                    r"\",
                );
                format!(
                    r"Use \{operator}; plain {operator} is set in italics as a product of variables"
                )
            }
            NonbreakingSpace { command } => {
                fixes = fix("Use ~".into(), Span::new(self.span.from, command.from), "~");
                format!(
                    "Use ~ before {} so a line break can't separate it from the word before",
                    slice(command)
                )
            }
            Lint(rule, variant) => {
                let described = messages::describe(text, index, rule, variant, self.span, self.aux);
                fixes = described.fixes;
                described.message
            }
        };
        Some(SpannedDiagnostic {
            source,
            code,
            severity,
            message,
            span: self.span,
            fixes,
        })
    }
}
