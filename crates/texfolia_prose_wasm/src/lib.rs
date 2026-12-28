//! The prose extractor in `texfolia_core::prose` for JavaScript:
//! `@texfolia/prose` loads this module. Offsets are UTF-16 code units, as
//! JavaScript strings index them.
//!
//! Results are lists of numbers, with their strings one after another in
//! `strings()`: each string's length is among the numbers.

extern crate alloc;

use alloc::{collections::BTreeMap, string::String, vec::Vec};

use texfolia_core::{
    Document, Span,
    prose::{Argument, Item, Mode, ProseOptions, Run, WordCounts, count_words},
};
use wasm_bindgen::prelude::*;

#[derive(Default)]
struct Packed {
    numbers: Vec<u32>,
    strings: String,
}

impl Packed {
    fn number(&mut self, number: usize) {
        self.numbers.push(number as u32);
    }

    fn string(&mut self, string: &str) {
        self.number(string.encode_utf16().count());
        self.strings.push_str(string);
    }

    fn span(&mut self, span: Span) {
        self.number(span.from);
        self.number(span.to);
    }

    fn counts(&mut self, counts: WordCounts) {
        self.number(counts.text);
        self.number(counts.headers);
        self.number(counts.captions);
    }
}

/// A LaTeX document that stays in WebAssembly memory between edits.
#[wasm_bindgen]
pub struct ProseDocument {
    document: Document<u16>,
    options: ProseOptions,
    runs: Vec<Run>,
    strings: String,
}

#[wasm_bindgen]
impl ProseDocument {
    /// `macros` has a macro per string: its name, then `prose` or `skip` for
    /// each argument, separated by spaces.
    #[wasm_bindgen(constructor)]
    pub fn new(text: Vec<u16>, check: bool, macros: Vec<String>) -> Self {
        let macros = macros.iter().map(|signature| {
            let mut words = signature.split(' ');
            let name = words.next().unwrap_or_default();
            let arguments = words.map(|word| match word {
                "prose" => Argument::Prose,
                _ => Argument::Skip,
            });
            (name.into(), arguments.collect())
        });
        Self {
            document: Document::for_syntax(text),
            options: ProseOptions {
                mode: if check { Mode::Check } else { Mode::Count },
                macros: macros.collect(),
            },
            runs: Vec::new(),
            strings: String::new(),
        }
    }

    /// Replaces `from..to`, parsing again only what the edit can affect.
    pub fn replace(&mut self, from: usize, to: usize, text: &[u16]) -> Result<(), JsValue> {
        self.document
            .replace(Span::new(from, to), text)
            .map_err(|_| JsValue::from_str("Edit is outside the document"))
    }

    /// The words and structure, as six numbers each: the kind, `from`, `to`,
    /// the length of its string, and two that depend on the kind.
    pub fn items(&mut self) -> Vec<u32> {
        let mut out = Packed::default();
        for item in self.document.prose(&self.options) {
            let (kind, span, string, first, second) = match &item {
                Item::Word {
                    span,
                    text,
                    role,
                    preamble,
                } => (
                    0,
                    *span,
                    text.as_str(),
                    *role as usize,
                    usize::from(*preamble),
                ),
                Item::Section {
                    from,
                    line,
                    level,
                    title,
                } => (1, at(*from), title.as_str(), usize::from(*level), *line),
                Item::Abstract { from } => (2, at(*from), "", 0, 0),
                Item::Include { from, target } => (3, at(*from), target.as_str(), 0, 0),
                Item::Document { from, open } => (4, at(*from), "", usize::from(*open), 0),
            };
            out.number(kind);
            out.span(span);
            out.string(string);
            out.number(first);
            out.number(second);
        }
        self.strings = out.strings;
        out.numbers
    }

    /// The prose as runs of plain text: each one's text length, role, whether
    /// it is continued, `from`, `to`, and its placeholders' count and ranges.
    pub fn runs(&mut self) -> Vec<u32> {
        self.runs = self.document.prose_runs(&self.options.macros);
        let mut out = Packed::default();
        for run in &self.runs {
            out.string(&run.text);
            out.number(run.role as usize);
            out.number(usize::from(run.continued));
            out.span(run.span());
            out.number(run.placeholders.len());
            for &placeholder in &run.placeholders {
                out.span(placeholder);
            }
        }
        self.strings = out.strings;
        out.numbers
    }

    /// The strings of the last `items` or `runs`.
    pub fn strings(&mut self) -> String {
        core::mem::take(&mut self.strings)
    }

    /// The source range, `[from, to]`, of a range of the text of a run from
    /// the last `runs`.
    pub fn source(&self, run: usize, from: usize, to: usize) -> Vec<u32> {
        let span = self
            .runs
            .get(run)
            .map(|run| run.source(Span::new(from, to)))
            .unwrap_or_default();
        [span.from as u32, span.to as u32].into()
    }
}

fn at(offset: usize) -> Span {
    Span::new(offset, offset)
}

/// A project's word count.
#[wasm_bindgen]
pub struct Count {
    packed: Packed,
}

#[wasm_bindgen]
impl Count {
    /// Counts from `root`. `files` alternates paths and texts.
    #[wasm_bindgen(constructor)]
    pub fn new(files: Vec<String>, root: &str) -> Self {
        let mut files = files.into_iter();
        let mut sources = BTreeMap::new();
        while let (Some(path), Some(text)) = (files.next(), files.next()) {
            sources.insert(path, text.encode_utf16().collect::<Vec<_>>());
        }
        let count = count_words(&sources, root);
        let mut packed = Packed::default();
        packed.counts(count.counts);
        packed.number(count.sections.len());
        for section in &count.sections {
            packed.string(&section.path);
            packed.number(section.line);
            packed.string(&section.title);
            // 0 for the front matter.
            packed.number(section.level.map_or(0, |level| usize::from(level) + 1));
            packed.counts(section.counts);
        }
        packed.number(count.files.len());
        for file in &count.files {
            packed.string(&file.path);
            packed.counts(file.counts);
        }
        Self { packed }
    }

    /// The totals, the sections and the files, in the order written above.
    pub fn numbers(&self) -> Vec<u32> {
        self.packed.numbers.clone()
    }

    pub fn strings(&self) -> String {
        self.packed.strings.clone()
    }
}
