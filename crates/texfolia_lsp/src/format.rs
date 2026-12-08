use std::path::Path;

use lsp_types::{Position, Range, TextEdit};
use texfolia_core::config::{CONFIG_FILENAME, FmtConfig};
use texfolia_core::format::{FormatOptions, format, format_edits};

/// Format LaTeX / BibTeX / `.sty` / `.cls` source with `cfg`, as `texfolia fmt` does.
pub fn format_latex(input: &str, cfg: &FmtConfig) -> String {
    format(input, &FormatOptions::from_config(cfg))
}

/// The edits that format `text` with `cfg`, as LSP edits that replace only
/// what changes, so the client keeps cursors, selections and folds.
pub fn format_text_edits(text: &str, cfg: &FmtConfig) -> Vec<TextEdit> {
    let formatted = format_edits(text, &FormatOptions::from_config(cfg));
    let mut position = Utf16Positions::new(text);
    formatted
        .edits
        .iter()
        .map(|edit| TextEdit {
            range: Range {
                start: position.at(edit.from),
                end: position.at(edit.to),
            },
            new_text: formatted.text(edit).to_string(),
        })
        .collect()
}

/// LSP positions (zero-based line, UTF-16 column) of increasing byte offsets.
struct Utf16Positions<'a> {
    text: &'a [u8],
    offset: usize,
    line: u32,
    character: u32,
}

impl<'a> Utf16Positions<'a> {
    fn new(text: &'a str) -> Self {
        Self {
            text: text.as_bytes(),
            offset: 0,
            line: 0,
            character: 0,
        }
    }

    fn at(&mut self, offset: usize) -> Position {
        debug_assert!(offset >= self.offset);
        for &byte in &self.text[self.offset..offset] {
            match byte {
                b'\n' => {
                    self.line += 1;
                    self.character = 0;
                }
                // UTF-8 continuation bytes add nothing; a four-byte
                // sequence is two UTF-16 units.
                0x80..=0xbf => {}
                0xf0..=0xff => self.character += 2,
                _ => self.character += 1,
            }
        }
        self.offset = offset;
        Position {
            line: self.line,
            character: self.character,
        }
    }
}

/// Returns true if a file should be linted by `texfolia_core` (`.tex`, `.ltx`,
/// or a LaTeX language ID).
pub fn is_lintable(language_id: &str, path: Option<&Path>) -> bool {
    if let Some(ext) = path.and_then(|p| p.extension()).and_then(|e| e.to_str()) {
        let lower = ext.to_ascii_lowercase();
        if matches!(lower.as_str(), "bib" | "sty" | "cls" | "toml") {
            return false;
        }
        if matches!(lower.as_str(), "tex" | "ltx") {
            return true;
        }
    }
    matches!(language_id, "latex" | "tex" | "plaintex")
}

/// Returns true if a file can be formatted (`.tex`, `.ltx`, `.bib`,
/// `.sty`, `.cls`, or a LaTeX/BibTeX language ID).
pub fn is_formattable(language_id: &str, path: Option<&Path>) -> bool {
    if let Some(ext) = path.and_then(|p| p.extension()).and_then(|e| e.to_str()) {
        let lower = ext.to_ascii_lowercase();
        if lower == "toml" {
            return false;
        }
        if matches!(lower.as_str(), "tex" | "ltx" | "bib" | "sty" | "cls") {
            return true;
        }
    }
    matches!(language_id, "latex" | "tex" | "plaintex" | "bibtex")
}

/// Returns true if `path` points to a `texfolia.toml` configuration file.
pub fn is_config_file(path: Option<&Path>) -> bool {
    path.and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .is_some_and(|name| name == CONFIG_FILENAME)
}
