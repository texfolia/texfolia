use texfolia_core::{Document, LintOptions, Span};
use wasm_bindgen::prelude::*;

/// A LaTeX document that stays in WebAssembly memory between edits.
#[wasm_bindgen]
pub struct LatexDocument(Document<u16>);

#[wasm_bindgen]
impl LatexDocument {
    #[wasm_bindgen(constructor)]
    pub fn new(text: Vec<u16>) -> Self {
        Self(Document::for_lint(text))
    }

    /// Edit by UTF-16 offsets, including for strings with unpaired surrogates.
    pub fn replace(&mut self, from: usize, to: usize, text: &[u16]) -> Result<(), JsError> {
        self.0
            .replace(Span::new(from, to), text)
            .map_err(|_| JsError::new("Edit is outside the document"))
    }

    #[wasm_bindgen(js_name = scannedUnits)]
    pub fn scanned_units(&self) -> usize {
        self.0.scanned_units()
    }

    /// Return Diagnostic[] as JSON. The caller can decode it in its own realm.
    pub fn diagnostics(
        &self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<String, JsError> {
        self.serialize_diagnostics(rules, path, false)
    }

    #[wasm_bindgen(js_name = syntaxDiagnostics)]
    pub fn syntax_diagnostics(
        &self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<String, JsError> {
        self.serialize_diagnostics(rules, path, true)
    }
}

impl LatexDocument {
    fn serialize_diagnostics(
        &self,
        rules: Option<String>,
        path: Option<String>,
        syntax_only: bool,
    ) -> Result<String, JsError> {
        let rules = rules
            .as_deref()
            .map(serde_json::from_str)
            .transpose()
            .map_err(|error| JsError::new(&error.to_string()))?;
        let options = LintOptions {
            rules: rules.as_ref(),
            path: path.as_deref(),
        };
        let diagnostics = if syntax_only {
            self.0.syntax_diagnostics(options)
        } else {
            self.0.diagnostics(options)
        };
        serde_json::to_string(&diagnostics).map_err(|error| JsError::new(&error.to_string()))
    }
}

#[wasm_bindgen]
pub fn rules() -> Result<String, JsError> {
    serde_json::to_string(texfolia_core::RULES).map_err(|error| JsError::new(&error.to_string()))
}

#[cfg(feature = "config")]
#[wasm_bindgen(js_name = parseConfig)]
pub fn parse_config(text: &str, path: Option<String>) -> Result<String, JsError> {
    serde_json::to_string(&texfolia_core::config::parse_config(text, path.as_deref()))
        .map_err(|error| JsError::new(&error.to_string()))
}
