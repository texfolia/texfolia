use std::collections::BTreeMap;

use napi::{Error, Result, Status, bindgen_prelude::Uint16Array};
use napi_derive::napi;
use serde::Serialize;
use serde_json::Value;
use texfolia_core::{Diagnostic, Document, LintOptions, RuleLevel, Span};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OffsetEdit {
    from: usize,
    to: usize,
    text: String,
}

#[derive(Serialize)]
struct OffsetFix {
    title: String,
    edits: Vec<OffsetEdit>,
    safe: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OffsetDiagnostic {
    source: &'static str,
    code: &'static str,
    severity: RuleLevel,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    from: usize,
    to: usize,
    line: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    column: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    end_line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    end_column: Option<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    fixes: Vec<OffsetFix>,
}

fn to_offset_diagnostics(
    doc: &Document<u16>,
    diagnostics: Vec<Diagnostic>,
) -> Vec<OffsetDiagnostic> {
    diagnostics
        .into_iter()
        .map(|diag| {
            let span = doc.location_span(&diag.location);
            let fixes = diag
                .fixes
                .into_iter()
                .map(|fix| OffsetFix {
                    title: fix.title,
                    safe: fix.safe,
                    edits: fix
                        .edits
                        .into_iter()
                        .map(|edit| {
                            let edit_span = doc.location_span(&edit.location);
                            OffsetEdit {
                                from: edit_span.from,
                                to: edit_span.to,
                                text: edit.text,
                            }
                        })
                        .collect(),
                })
                .collect();
            OffsetDiagnostic {
                source: diag.source,
                code: diag.code,
                severity: diag.severity,
                message: diag.message,
                path: diag.path,
                from: span.from,
                to: span.to,
                line: diag.location.line,
                column: diag.location.column,
                end_line: diag.location.end_line,
                end_column: diag.location.end_column,
                fixes,
            }
        })
        .collect()
}

#[napi]
pub struct LatexDocument(Document<u16>);

#[napi]
impl LatexDocument {
    #[napi(constructor)]
    pub fn new(text: Uint16Array) -> Self {
        Self(Document::for_lint(text.to_vec()))
    }

    #[napi]
    pub fn replace(&mut self, from: u32, to: u32, text: Uint16Array) -> Result<()> {
        self.0
            .replace(Span::new(from as usize, to as usize), &text)
            .map_err(|_| Error::new(Status::InvalidArg, "Edit is outside the document"))
    }

    #[napi]
    pub fn scanned_units(&self) -> u32 {
        self.0.scanned_units() as u32
    }

    #[napi]
    pub fn diagnostics(&self, rules: Option<Value>, path: Option<String>) -> Result<Value> {
        let rules = levels(rules)?;
        let options = LintOptions {
            rules: rules.as_ref(),
            path: path.as_deref(),
        };
        json(self.0.diagnostics(options))
    }

    #[napi]
    pub fn syntax_diagnostics(&self, rules: Option<Value>, path: Option<String>) -> Result<Value> {
        let rules = levels(rules)?;
        let options = LintOptions {
            rules: rules.as_ref(),
            path: path.as_deref(),
        };
        json(self.0.syntax_diagnostics(options))
    }

    #[napi]
    pub fn offset_diagnostics(
        &mut self,
        rules: Option<Value>,
        path: Option<String>,
    ) -> Result<Value> {
        let rules = levels(rules)?;
        let options = LintOptions {
            rules: rules.as_ref(),
            path: path.as_deref(),
        };
        let diagnostics = self.0.incremental_diagnostics(options);
        json(to_offset_diagnostics(&self.0, diagnostics))
    }

    #[napi]
    pub fn offset_syntax_diagnostics(
        &mut self,
        rules: Option<Value>,
        path: Option<String>,
    ) -> Result<Value> {
        let rules = levels(rules)?;
        let options = LintOptions {
            rules: rules.as_ref(),
            path: path.as_deref(),
        };
        let diagnostics = self.0.incremental_syntax_diagnostics(options);
        json(to_offset_diagnostics(&self.0, diagnostics))
    }

    /// The edits that apply the first eligible fix of each problem, in UTF-16
    /// offsets sorted by position.
    #[napi]
    pub fn fix_edits(
        &self,
        rules: Option<Value>,
        path: Option<String>,
        unsafe_fixes: bool,
    ) -> Result<Value> {
        let rules = levels(rules)?;
        let options = LintOptions {
            rules: rules.as_ref(),
            path: path.as_deref(),
        };
        json(
            self.0
                .fix_edits(options, unsafe_fixes)
                .into_iter()
                .map(|(span, text)| OffsetEdit {
                    from: span.from,
                    to: span.to,
                    text,
                })
                .collect::<Vec<_>>(),
        )
    }
}

#[napi]
pub fn rules() -> Result<Value> {
    json(texfolia_core::RULES)
}

/// Lints and applies fixes until none apply, at most ten rounds.
#[napi]
pub fn fix(
    text: String,
    rules: Option<Value>,
    path: Option<String>,
    unsafe_fixes: bool,
) -> Result<Value> {
    let rules = levels(rules)?;
    let options = LintOptions {
        rules: rules.as_ref(),
        path: path.as_deref(),
    };
    json(texfolia_core::fix(&text, options, unsafe_fixes))
}

#[napi]
pub fn parse_config(text: String, path: Option<String>) -> Result<Value> {
    json(texfolia_core::config::check_config(&text, path.as_deref()))
}

fn levels(value: Option<Value>) -> Result<Option<BTreeMap<String, RuleLevel>>> {
    value
        .map(serde_json::from_value)
        .transpose()
        .map_err(|error| Error::new(Status::InvalidArg, error.to_string()))
}

fn json(value: impl serde::Serialize) -> Result<Value> {
    serde_json::to_value(value).map_err(|error| Error::from_reason(error.to_string()))
}
