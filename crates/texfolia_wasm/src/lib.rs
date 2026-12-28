extern crate alloc;

use alloc::{collections::BTreeMap, string::String, vec::Vec};

use texfolia_core::{
    Category, Diagnostic, Document, DocumentSymbols, FixKind, LintOptions, Location, OutlineItem,
    RuleLevel, Span, SplicedFile, SplicedSegment,
};
use wasm_bindgen::prelude::*;

/// A LaTeX document that stays in WebAssembly memory between edits.
#[wasm_bindgen]
pub struct LatexDocument {
    doc: Document<u16>,
    packed_numbers: Vec<u32>,
    packed_strings: String,
    /// The last rule levels passed in, as JSON and parsed: an editor passes
    /// the same ones on every keystroke.
    rules: Option<(String, BTreeMap<String, RuleLevel>)>,
}

#[wasm_bindgen]
impl LatexDocument {
    #[wasm_bindgen(constructor)]
    pub fn new(text: Vec<u16>) -> Self {
        Self {
            doc: Document::for_lint(text),
            packed_numbers: Vec::new(),
            packed_strings: String::new(),
            rules: None,
        }
    }

    /// Create an incremental document that retains the event stream for symbol & outline extraction.
    #[wasm_bindgen(js_name = forAnalysis)]
    pub fn for_analysis(text: Vec<u16>) -> Self {
        Self {
            doc: Document::for_syntax(text),
            packed_numbers: Vec::new(),
            packed_strings: String::new(),
            rules: None,
        }
    }

    /// Edit by UTF-16 offsets, including for strings with unpaired surrogates.
    pub fn replace(&mut self, from: usize, to: usize, text: &[u16]) -> Result<(), JsValue> {
        self.doc
            .replace(Span::new(from, to), text)
            .map_err(|_| JsValue::from_str("Edit is outside the document"))
    }

    /// Update the document to `text` using a minimal common-prefix/suffix incremental edit.
    #[wasm_bindgen(js_name = setText)]
    pub fn set_text(&mut self, text: &[u16]) -> Result<(), JsValue> {
        let old = self.doc.text();
        if old == text {
            return Ok(());
        }
        let min_len = old.len().min(text.len());
        let mut prefix = 0;
        while prefix < min_len && old[prefix] == text[prefix] {
            prefix += 1;
        }
        let max_suffix = min_len - prefix;
        let mut suffix = 0;
        while suffix < max_suffix && old[old.len() - 1 - suffix] == text[text.len() - 1 - suffix] {
            suffix += 1;
        }
        let from = prefix;
        let to = old.len() - suffix;
        let replacement = &text[prefix..text.len() - suffix];
        self.doc
            .replace(Span::new(from, to), replacement)
            .map_err(|_| JsValue::from_str("Edit is outside the document"))
    }

    #[wasm_bindgen(js_name = scannedUnits)]
    pub fn scanned_units(&self) -> usize {
        self.doc.scanned_units()
    }

    /// Extract project-analysis symbols and outline markers as JSON.
    pub fn symbols(&self) -> String {
        let syms = self.doc.symbols();
        serialize_symbols(&syms)
    }

    /// Pack Diagnostic[] into internal flat numeric + string buffers.
    /// Returns the number of diagnostics. When 0, no buffers need to be read.
    #[wasm_bindgen(js_name = packDiagnostics)]
    pub fn pack_diagnostics(
        &mut self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<u32, JsValue> {
        self.pack_diagnostics_impl(rules, path, false, false)
    }

    #[wasm_bindgen(js_name = packSyntaxDiagnostics)]
    pub fn pack_syntax_diagnostics(
        &mut self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<u32, JsValue> {
        self.pack_diagnostics_impl(rules, path, true, false)
    }

    #[wasm_bindgen(js_name = packOffsetDiagnostics)]
    pub fn pack_offset_diagnostics(
        &mut self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<u32, JsValue> {
        self.pack_diagnostics_impl(rules, path, false, true)
    }

    #[wasm_bindgen(js_name = packOffsetSyntaxDiagnostics)]
    pub fn pack_offset_syntax_diagnostics(
        &mut self,
        rules: Option<String>,
        path: Option<String>,
    ) -> Result<u32, JsValue> {
        self.pack_diagnostics_impl(rules, path, true, true)
    }

    /// Flat numeric fields from the last `pack*Diagnostics` call.
    #[wasm_bindgen(js_name = packedNumbers)]
    pub fn packed_numbers(&self) -> Vec<u32> {
        self.packed_numbers.clone()
    }

    /// Concatenated strings from the last `pack*Diagnostics` call, indexed by UTF-16 lengths.
    #[wasm_bindgen(js_name = packedStrings)]
    pub fn packed_strings(&self) -> String {
        self.packed_strings.clone()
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

    /// The edits that apply the first eligible fix of each problem, as JSON
    /// `[{ from, to, text }]` in UTF-16 offsets sorted by position.
    #[wasm_bindgen(js_name = fixEdits)]
    pub fn fix_edits(
        &mut self,
        rules: Option<String>,
        path: Option<String>,
        unsafe_fixes: bool,
    ) -> Result<String, JsValue> {
        self.cache_rules(rules)?;
        let options = LintOptions {
            rules: self.rules.as_ref().map(|(_, parsed)| parsed),
            path: path.as_deref(),
        };
        let edits = self.doc.fix_edits(options, unsafe_fixes);
        let mut out = String::with_capacity(edits.len() * 32 + 2);
        out.push('[');
        for (i, (span, text)) in edits.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str("{\"from\":");
            write_usize(&mut out, span.from);
            out.push_str(",\"to\":");
            write_usize(&mut out, span.to);
            out.push_str(",\"text\":");
            write_json_str(&mut out, text);
            out.push('}');
        }
        out.push(']');
        Ok(out)
    }
}

impl LatexDocument {
    /// Parses rule levels unless they're the ones parsed last time.
    fn cache_rules(&mut self, rules: Option<String>) -> Result<(), JsValue> {
        match rules {
            None => self.rules = None,
            Some(json) if self.rules.as_ref().is_some_and(|(last, _)| *last == json) => {}
            Some(json) => {
                let parsed = parse_rules_json(&json).map_err(JsValue::from_str)?;
                self.rules = Some((json, parsed));
            }
        }
        Ok(())
    }

    fn pack_diagnostics_impl(
        &mut self,
        rules: Option<String>,
        path: Option<String>,
        syntax_only: bool,
        with_offsets: bool,
    ) -> Result<u32, JsValue> {
        self.cache_rules(rules)?;
        let options = LintOptions {
            rules: self.rules.as_ref().map(|(_, parsed)| parsed),
            path: path.as_deref(),
        };
        let diagnostics = match (with_offsets, syntax_only) {
            (true, true) => self.doc.incremental_syntax_diagnostics(options),
            (true, false) => self.doc.incremental_diagnostics(options),
            (false, true) => self.doc.syntax_diagnostics(options),
            (false, false) => self.doc.diagnostics(options),
        };
        self.packed_numbers.clear();
        self.packed_strings.clear();
        if diagnostics.is_empty() {
            return Ok(0);
        }
        self.packed_numbers.reserve(diagnostics.len() * 14);
        for diag in &diagnostics {
            self.packed_numbers.push(source_id(diag.source));
            match rule_code_id(diag.code) {
                Some(id) => self.packed_numbers.push(id),
                None => {
                    self.packed_numbers.push(u32::MAX);
                    self.packed_numbers.push(utf16_len_str(diag.code));
                    self.packed_strings.push_str(diag.code);
                }
            }
            self.packed_numbers.push(severity_id(diag.severity));
            self.packed_numbers.push(utf16_len_str(&diag.message));
            self.packed_strings.push_str(&diag.message);
            self.packed_numbers.push(u32::from(diag.path.is_some()));
            if with_offsets {
                let span = self.doc.location_span(&diag.location);
                self.packed_numbers.push(span.from as u32);
                self.packed_numbers.push(span.to as u32);
            }
            push_location(&mut self.packed_numbers, &diag.location);
            self.packed_numbers.push(diag.fixes.len() as u32);
            for fix in &diag.fixes {
                self.packed_numbers.push(u32::from(fix.safe));
                self.packed_numbers.push(utf16_len_str(&fix.title));
                self.packed_strings.push_str(&fix.title);
                self.packed_numbers.push(fix.edits.len() as u32);
                for edit in &fix.edits {
                    if with_offsets {
                        let edit_span = self.doc.location_span(&edit.location);
                        self.packed_numbers.push(edit_span.from as u32);
                        self.packed_numbers.push(edit_span.to as u32);
                    } else {
                        push_location(&mut self.packed_numbers, &edit.location);
                    }
                    self.packed_numbers.push(utf16_len_str(&edit.text));
                    self.packed_strings.push_str(&edit.text);
                }
            }
        }
        Ok(diagnostics.len() as u32)
    }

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
            self.doc.syntax_diagnostics(options)
        } else {
            self.doc.diagnostics(options)
        };
        let mut out = String::with_capacity(diagnostics.len() * 128 + 2);
        out.push('[');
        for (i, diag) in diagnostics.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            if with_offsets {
                write_offset_diagnostic(&mut out, &self.doc, diag);
            } else {
                write_diagnostic(&mut out, diag);
            }
        }
        out.push(']');
        Ok(out)
    }
}

/// The syntax tree of a document as eight numbers per node, in source order
/// and parents first: its kind, its span, the span inside its delimiters, the
/// span of its name, and the index of the first node after its descendants.
#[wasm_bindgen(js_name = parseSyntax)]
pub fn parse_syntax(text: Vec<u16>) -> Vec<u32> {
    let nodes = Document::for_syntax(text).syntax();
    let mut out = Vec::with_capacity(nodes.len() * 8);
    for node in nodes {
        out.push(node.kind as u32);
        for span in [node.span, node.inner, node.name] {
            out.push(span.from as u32);
            out.push(span.to as u32);
        }
        out.push(node.next as u32);
    }
    out
}

/// Lint a spliced multi-file buffer in a single pass, attributing diagnostics
/// and fixes back to their originating files.
///
/// `segments` is a flat array of 4-tuples: `[file_index, combined_from, combined_to, file_offset, ...]`.
/// Empty strings in `file_paths` and `file_rules` mean `None`.
#[wasm_bindgen(js_name = lintSpliced)]
pub fn lint_spliced(
    combined: &str,
    segments: &[u32],
    file_texts: Vec<String>,
    file_paths: Vec<String>,
    file_rules: Vec<String>,
) -> Result<String, JsValue> {
    if !segments.len().is_multiple_of(4) {
        return Err(JsValue::from_str("segments length must be a multiple of 4"));
    }
    let parsed_rules: Vec<Option<BTreeMap<String, RuleLevel>>> = file_rules
        .iter()
        .map(|raw| {
            if raw.is_empty() {
                Ok(None)
            } else {
                parse_rules_json(raw).map(Some)
            }
        })
        .collect::<Result<_, _>>()
        .map_err(JsValue::from_str)?;

    let spliced_segments: Vec<SplicedSegment> = segments
        .chunks_exact(4)
        .map(|chunk| SplicedSegment {
            file_index: chunk[0] as usize,
            combined_from: chunk[1] as usize,
            combined_to: chunk[2] as usize,
            file_offset: chunk[3] as usize,
        })
        .collect();

    let spliced_files: Vec<SplicedFile<'_>> = file_texts
        .iter()
        .enumerate()
        .map(|(i, text)| SplicedFile {
            text: text.as_str(),
            path: file_paths
                .get(i)
                .filter(|p| !p.is_empty())
                .map(String::as_str),
            rules: parsed_rules.get(i).and_then(Option::as_ref),
        })
        .collect();

    let diagnostics = texfolia_core::lint_spliced(combined, &spliced_segments, &spliced_files);
    let mut out = String::with_capacity(diagnostics.len() * 128 + 2);
    out.push('[');
    for (i, diag) in diagnostics.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        write_diagnostic(&mut out, diag);
    }
    out.push(']');
    Ok(out)
}

/// Lint and apply fixes until none apply, at most ten rounds. Returns
/// `{ output, fixed, diagnostics }` as JSON.
#[wasm_bindgen]
pub fn fix(
    text: &str,
    rules: Option<String>,
    path: Option<String>,
    unsafe_fixes: bool,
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
    let run = texfolia_core::fix(text, options, unsafe_fixes);
    let mut out = String::with_capacity(run.output.len() + run.diagnostics.len() * 128 + 48);
    out.push_str("{\"output\":");
    write_json_str(&mut out, &run.output);
    out.push_str(",\"fixed\":");
    write_usize(&mut out, run.fixed);
    out.push_str(",\"diagnostics\":[");
    for (i, diag) in run.diagnostics.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        write_diagnostic(&mut out, diag);
    }
    out.push_str("]}");
    Ok(out)
}

fn source_id(source: &str) -> u32 {
    match source {
        "lint" => 0,
        "syntax" => 1,
        "project" => 2,
        "compile" => 3,
        "config" => 4,
        _ => 0,
    }
}

fn severity_id(level: RuleLevel) -> u32 {
    match level {
        RuleLevel::Error => 0,
        RuleLevel::Warning => 1,
        RuleLevel::Info => 2,
        RuleLevel::Hint => 3,
        RuleLevel::Off => 4,
    }
}

fn rule_code_id(code: &str) -> Option<u32> {
    texfolia_core::Rule::from_code(code).map(|rule| rule as u32)
}

fn utf16_len_str(s: &str) -> u32 {
    if s.is_ascii() {
        s.len() as u32
    } else {
        s.encode_utf16().count() as u32
    }
}

fn push_location(out: &mut Vec<u32>, loc: &Location) {
    out.push(loc.line as u32);
    out.push(loc.column.unwrap_or(0) as u32);
    out.push(loc.end_line.unwrap_or(0) as u32);
    out.push(loc.end_column.unwrap_or(0) as u32);
}

fn serialize_symbols(syms: &DocumentSymbols) -> String {
    let mut out = String::with_capacity(256);
    out.push_str("{\"labels\":[");
    for (i, label) in syms.labels.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        write_json_str(&mut out, label);
    }
    out.push_str("],\"citations\":[");
    for (i, sym) in syms.citations.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str("{\"key\":");
        write_json_str(&mut out, &sym.key);
        out.push_str(",\"from\":");
        write_usize(&mut out, sym.span.from);
        out.push_str(",\"to\":");
        write_usize(&mut out, sym.span.to);
        out.push('}');
    }
    out.push_str("],\"references\":[");
    for (i, sym) in syms.references.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str("{\"key\":");
        write_json_str(&mut out, &sym.key);
        out.push_str(",\"from\":");
        write_usize(&mut out, sym.span.from);
        out.push_str(",\"to\":");
        write_usize(&mut out, sym.span.to);
        out.push('}');
    }
    out.push_str("],\"includes\":[");
    for (i, inc) in syms.includes.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str("{\"command\":");
        write_json_str(&mut out, inc.command);
        out.push_str(",\"key\":");
        write_json_str(&mut out, &inc.key);
        out.push_str(",\"from\":");
        write_usize(&mut out, inc.span.from);
        out.push_str(",\"to\":");
        write_usize(&mut out, inc.span.to);
        out.push('}');
    }
    out.push_str("],\"graphicsPaths\":[");
    for (i, gp) in syms.graphics_paths.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        write_json_str(&mut out, gp);
    }
    out.push_str("],\"packages\":[");
    for (i, pkg) in syms.packages.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        write_json_str(&mut out, pkg);
    }
    out.push_str("],\"commands\":[");
    for (i, command) in syms.commands.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        write_json_str(&mut out, command);
    }
    out.push_str("],\"outline\":[");
    for (i, item) in syms.outline.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        match item {
            OutlineItem::Section { line, level, title } => {
                out.push_str("{\"kind\":\"section\",\"line\":");
                write_usize(&mut out, *line);
                out.push_str(",\"level\":");
                write_usize(&mut out, usize::from(*level));
                out.push_str(",\"title\":");
                write_json_str(&mut out, title);
                out.push('}');
            }
            OutlineItem::Include { target } => {
                out.push_str("{\"kind\":\"include\",\"target\":");
                write_json_str(&mut out, target);
                out.push('}');
            }
        }
    }
    out.push_str("]}");
    out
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
    // Only ASCII is escaped, so what's between two escapes is copied at once.
    let mut copied = 0;
    for (i, byte) in value.bytes().enumerate() {
        if byte >= 0x20 && byte != b'"' && byte != b'\\' {
            continue;
        }
        out.push_str(&value[copied..i]);
        copied = i + 1;
        match byte {
            b'"' => out.push_str("\\\""),
            b'\\' => out.push_str("\\\\"),
            0x08 => out.push_str("\\b"),
            0x0c => out.push_str("\\f"),
            b'\n' => out.push_str("\\n"),
            b'\r' => out.push_str("\\r"),
            b'\t' => out.push_str("\\t"),
            _ => {
                const HEX: &[u8; 16] = b"0123456789abcdef";
                out.push_str("\\u00");
                out.push(HEX[usize::from(byte >> 4)] as char);
                out.push(HEX[usize::from(byte & 0xf)] as char);
            }
        }
    }
    out.push_str(&value[copied..]);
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
