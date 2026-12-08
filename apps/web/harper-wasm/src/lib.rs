use std::sync::Arc;

use harper_core::linting::{LintGroup, Linter as _, Suggestion};
use harper_core::parsers::PlainEnglish;
use harper_core::spell::FstDictionary;
use harper_core::{Dialect, Document, remove_overlaps};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct ProseSuggestion {
    kind: &'static str,
    text: String,
}

#[derive(Serialize)]
struct ProseLint {
    from: usize,
    to: usize,
    kind: String,
    message: String,
    suggestions: Vec<ProseSuggestion>,
}

/// Harper's curated English rules for one dialect.
#[wasm_bindgen]
pub struct Linter {
    dictionary: Arc<FstDictionary>,
    lint_group: LintGroup,
}

fn dialect(name: &str) -> Dialect {
    match name {
        "en-GB" => Dialect::British,
        "en-CA" => Dialect::Canadian,
        _ => Dialect::American,
    }
}

#[wasm_bindgen]
impl Linter {
    #[wasm_bindgen(constructor)]
    pub fn new(language: &str) -> Self {
        let dictionary = FstDictionary::curated();
        let lint_group = LintGroup::new_curated(dictionary.clone(), dialect(language));
        Self {
            dictionary,
            lint_group,
        }
    }

    /// Lints plain prose. Returns JSON matching `ProseLint[]` in the web app's
    /// spelling checker, with UTF-16 offsets.
    pub fn lint(&mut self, text: &str) -> String {
        let document = Document::new(text, &PlainEnglish, &self.dictionary);
        let mut lints = self.lint_group.lint(&document);
        remove_overlaps(&mut lints);
        let source = document.get_source();
        let mut utf16 = Vec::with_capacity(source.len() + 1);
        let mut offset = 0;
        for c in source {
            utf16.push(offset);
            offset += c.len_utf16();
        }
        utf16.push(offset);
        let out: Vec<ProseLint> = lints
            .into_iter()
            .map(|lint| ProseLint {
                from: utf16[lint.span.start],
                to: utf16[lint.span.end],
                kind: lint.lint_kind.to_string_key(),
                message: lint.message,
                suggestions: lint
                    .suggestions
                    .into_iter()
                    .map(|s| match s {
                        Suggestion::ReplaceWith(t) => ProseSuggestion {
                            kind: "replace",
                            text: t.iter().collect(),
                        },
                        Suggestion::InsertAfter(t) => ProseSuggestion {
                            kind: "insert",
                            text: t.iter().collect(),
                        },
                        Suggestion::Remove => ProseSuggestion {
                            kind: "remove",
                            text: String::new(),
                        },
                    })
                    .collect(),
            })
            .collect();
        serde_json::to_string(&out).unwrap_or_default()
    }
}
