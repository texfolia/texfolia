extern crate alloc;

use alloc::{collections::BTreeMap, string::String};

use texfolia_core::{
    Category, Diagnostic, Document, FixKind, LintOptions, Location, RuleLevel, Span,
};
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
    pub fn replace(&mut self, from: usize, to: usize, text: &[u16]) -> Result<(), JsValue> {
        self.0
            .replace(Span::new(from, to), text)
            .map_err(|_| JsValue::from_str("Edit is outside the document"))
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
    ) -> Result<String, JsValue> {
        self.serialize_diagnostics(rules, path, false, false)
    }

    #[wasm_bindgen(js_name = syntaxDiagnostics)]
    pub fn syntax_diagnostics(
        &self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<String, JsValue> {
        self.serialize_diagnostics(rules, path, true, false)
    }

    /// Return diagnostics with UTF-16 `from`/`to` offsets on both diagnostics and fix edits.
    #[wasm_bindgen(js_name = offsetDiagnostics)]
    pub fn offset_diagnostics(
        &self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<String, JsValue> {
        self.serialize_diagnostics(rules, path, false, true)
    }

    /// Return syntax diagnostics with UTF-16 `from`/`to` offsets.
    #[wasm_bindgen(js_name = offsetSyntaxDiagnostics)]
    pub fn offset_syntax_diagnostics(
        &self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<String, JsValue> {
        self.serialize_diagnostics(rules, path, true, true)
    }
}

impl LatexDocument {
    fn serialize_diagnostics(
        &self,
        rules: Option<String>,
        path: Option<String>,
        syntax_only: bool,
        with_offsets: bool,
    ) -> Result<String, JsValue> {
        let rules = rules
            .as_deref()
            .map(parse_rules_json)
            .transpose()
            .map_err(JsValue::from_str)?;
        let options = LintOptions {
            rules: rules.as_ref(),
            path: path.as_deref(),
        };
        let diagnostics = if syntax_only {
            self.0.syntax_diagnostics(options)
        } else {
            self.0.diagnostics(options)
        };
        let mut out = String::with_capacity(diagnostics.len() * 128 + 2);
        out.push('[');
        for (i, diag) in diagnostics.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            if with_offsets {
                write_offset_diagnostic(&mut out, &self.0, diag);
            } else {
                write_diagnostic(&mut out, diag);
            }
        }
        out.push(']');
        Ok(out)
    }
}

#[wasm_bindgen]
pub fn rules() -> String {
    let mut out = String::with_capacity(texfolia_core::RULES.len() * 160 + 2);
    out.push('[');
    for (i, rule) in texfolia_core::RULES.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str("{\"code\":");
        write_json_str(&mut out, rule.code);
        out.push_str(",\"category\":");
        write_json_str(&mut out, category_str(rule.category));
        out.push_str(",\"level\":");
        write_json_str(&mut out, rule.level.as_str());
        out.push_str(",\"fix\":");
        write_json_str(&mut out, fix_kind_str(rule.fix));
        out.push_str(",\"description\":");
        write_json_str(&mut out, rule.description);
        out.push('}');
    }
    out.push(']');
    out
}

/// Read a texfolia.toml as the CLI and language server do. Returns
/// `{ config?, diagnostics }` as JSON.
#[cfg(feature = "config")]
#[wasm_bindgen(js_name = parseConfig)]
pub fn parse_config(text: &str, path: Option<String>) -> Result<String, JsValue> {
    serde_json::to_string(&texfolia_core::config::check_config(text, path.as_deref()))
        .map_err(|error| JsValue::from_str(&error.to_string()))
}

fn category_str(category: Category) -> &'static str {
    match category {
        Category::Correctness => "correctness",
        Category::Suspicious => "suspicious",
        Category::Style => "style",
        Category::Deprecated => "deprecated",
        Category::Pedantic => "pedantic",
    }
}

fn fix_kind_str(fix: FixKind) -> &'static str {
    match fix {
        FixKind::Safe => "safe",
        FixKind::Unsafe => "unsafe",
        FixKind::Mixed => "mixed",
        FixKind::None => "none",
    }
}

fn write_diagnostic(out: &mut String, diag: &Diagnostic) {
    out.push_str("{\"source\":");
    write_json_str(out, diag.source);
    out.push_str(",\"code\":");
    write_json_str(out, diag.code);
    out.push_str(",\"severity\":");
    write_json_str(out, diag.severity.as_str());
    out.push_str(",\"message\":");
    write_json_str(out, &diag.message);
    if let Some(path) = &diag.path {
        out.push_str(",\"path\":");
        write_json_str(out, path);
    }
    write_location_fields(out, &diag.location);
    if !diag.fixes.is_empty() {
        out.push_str(",\"fixes\":[");
        for (i, fix) in diag.fixes.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str("{\"title\":");
            write_json_str(out, &fix.title);
            out.push_str(",\"edits\":[");
            for (j, edit) in fix.edits.iter().enumerate() {
                if j > 0 {
                    out.push(',');
                }
                out.push('{');
                write_location_fields_no_leading_comma(out, &edit.location);
                out.push_str(",\"text\":");
                write_json_str(out, &edit.text);
                out.push('}');
            }
            out.push_str("],\"safe\":");
            out.push_str(if fix.safe { "true" } else { "false" });
            out.push('}');
        }
        out.push(']');
    }
    out.push('}');
}

fn write_offset_diagnostic(out: &mut String, doc: &Document<u16>, diag: &Diagnostic) {
    let span = doc.location_span(&diag.location);
    out.push_str("{\"source\":");
    write_json_str(out, diag.source);
    out.push_str(",\"code\":");
    write_json_str(out, diag.code);
    out.push_str(",\"severity\":");
    write_json_str(out, diag.severity.as_str());
    out.push_str(",\"message\":");
    write_json_str(out, &diag.message);
    if let Some(path) = &diag.path {
        out.push_str(",\"path\":");
        write_json_str(out, path);
    }
    out.push_str(",\"from\":");
    write_usize(out, span.from);
    out.push_str(",\"to\":");
    write_usize(out, span.to);
    write_location_fields(out, &diag.location);
    if !diag.fixes.is_empty() {
        out.push_str(",\"fixes\":[");
        for (i, fix) in diag.fixes.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str("{\"title\":");
            write_json_str(out, &fix.title);
            out.push_str(",\"edits\":[");
            for (j, edit) in fix.edits.iter().enumerate() {
                if j > 0 {
                    out.push(',');
                }
                let edit_span = doc.location_span(&edit.location);
                out.push_str("{\"from\":");
                write_usize(out, edit_span.from);
                out.push_str(",\"to\":");
                write_usize(out, edit_span.to);
                out.push_str(",\"text\":");
                write_json_str(out, &edit.text);
                out.push('}');
            }
            out.push_str("],\"safe\":");
            out.push_str(if fix.safe { "true" } else { "false" });
            out.push('}');
        }
        out.push(']');
    }
    out.push('}');
}

fn write_location_fields(out: &mut String, loc: &Location) {
    out.push(',');
    write_location_fields_no_leading_comma(out, loc);
}

fn write_location_fields_no_leading_comma(out: &mut String, loc: &Location) {
    out.push_str("\"line\":");
    write_usize(out, loc.line);
    if let Some(column) = loc.column {
        out.push_str(",\"column\":");
        write_usize(out, column);
    }
    if let Some(end_line) = loc.end_line {
        out.push_str(",\"endLine\":");
        write_usize(out, end_line);
    }
    if let Some(end_column) = loc.end_column {
        out.push_str(",\"endColumn\":");
        write_usize(out, end_column);
    }
}

fn write_usize(out: &mut String, mut value: usize) {
    if value == 0 {
        out.push('0');
        return;
    }
    let mut buf = [0u8; 20];
    let mut i = buf.len();
    while value > 0 {
        i -= 1;
        buf[i] = b'0' + (value % 10) as u8;
        value /= 10;
    }
    // SAFETY: digits are ASCII.
    for &b in &buf[i..] {
        out.push(b as char);
    }
}

fn write_json_str(out: &mut String, value: &str) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\x08' => out.push_str("\\b"),
            '\x0c' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let code = c as u32;
                const HEX: &[u8; 16] = b"0123456789abcdef";
                out.push_str("\\u00");
                out.push(HEX[((code >> 4) & 0xf) as usize] as char);
                out.push(HEX[(code & 0xf) as usize] as char);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

/// Parse a flat JSON object mapping rule code strings to `RuleLevel` strings.
fn parse_rules_json(input: &str) -> Result<BTreeMap<String, RuleLevel>, &'static str> {
    let bytes = input.as_bytes();
    let mut i = 0;
    let skip_ws = |i: &mut usize| {
        while *i < bytes.len() && matches!(bytes[*i], b' ' | b'\t' | b'\r' | b'\n') {
            *i += 1;
        }
    };
    let parse_str = |i: &mut usize| -> Result<String, &'static str> {
        if *i >= bytes.len() || bytes[*i] != b'"' {
            return Err("Expected JSON string");
        }
        *i += 1;
        let mut s = String::new();
        while *i < bytes.len() {
            let b = bytes[*i];
            if b == b'"' {
                *i += 1;
                return Ok(s);
            }
            if b == b'\\' {
                *i += 1;
                if *i >= bytes.len() {
                    return Err("Unterminated escape in JSON string");
                }
                match bytes[*i] {
                    b'"' => s.push('"'),
                    b'\\' => s.push('\\'),
                    b'/' => s.push('/'),
                    b'b' => s.push('\x08'),
                    b'f' => s.push('\x0c'),
                    b'n' => s.push('\n'),
                    b'r' => s.push('\r'),
                    b't' => s.push('\t'),
                    _ => return Err("Unsupported escape in rules JSON"),
                }
                *i += 1;
            } else {
                let rest = &input[*i..];
                let ch = rest.chars().next().ok_or("Invalid UTF-8")?;
                s.push(ch);
                *i += ch.len_utf8();
            }
        }
        Err("Unterminated JSON string")
    };

    skip_ws(&mut i);
    if i >= bytes.len() || bytes[i] != b'{' {
        return Err("Expected JSON object for rules");
    }
    i += 1;
    let mut map = BTreeMap::new();
    skip_ws(&mut i);
    if i < bytes.len() && bytes[i] == b'}' {
        i += 1;
        skip_ws(&mut i);
        return if i == bytes.len() {
            Ok(map)
        } else {
            Err("Trailing characters in rules JSON")
        };
    }
    loop {
        skip_ws(&mut i);
        let key = parse_str(&mut i)?;
        skip_ws(&mut i);
        if i >= bytes.len() || bytes[i] != b':' {
            return Err("Expected ':' in rules JSON");
        }
        i += 1;
        skip_ws(&mut i);
        let val = parse_str(&mut i)?;
        let level = RuleLevel::parse(&val).ok_or("Invalid rule level in rules JSON")?;
        map.insert(key, level);
        skip_ws(&mut i);
        if i >= bytes.len() {
            return Err("Unterminated rules JSON object");
        }
        match bytes[i] {
            b',' => i += 1,
            b'}' => {
                i += 1;
                skip_ws(&mut i);
                return if i == bytes.len() {
                    Ok(map)
                } else {
                    Err("Trailing characters in rules JSON")
                };
            }
            _ => return Err("Expected ',' or '}' in rules JSON"),
        }
    }
}
