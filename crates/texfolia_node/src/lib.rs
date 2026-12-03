use std::collections::BTreeMap;

use napi::{Error, Result, Status, bindgen_prelude::Uint16Array};
use napi_derive::napi;
use serde_json::Value;
use texfolia_core::{Document, LintOptions, RuleLevel, Span};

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
}

#[napi]
pub fn rules() -> Result<Value> {
    json(texfolia_core::RULES)
}

#[napi]
pub fn parse_config(text: String, path: Option<String>) -> Result<Value> {
    json(texfolia_core::config::parse_config(&text, path.as_deref()))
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
