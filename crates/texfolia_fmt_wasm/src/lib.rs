//! The formatter in `texfolia_core::format` for JavaScript: `@texfolia/fmt`
//! loads this module. Offsets are UTF-16 code units, as JavaScript strings
//! index them.

extern crate alloc;

use alloc::{string::String, vec::Vec};

use texfolia_core::format::{FormatOptions, Formatted, format_edits};
use wasm_bindgen::prelude::*;

/// Formats LaTeX with one set of options.
#[wasm_bindgen]
pub struct Formatter {
    options: FormatOptions,
    inserted: String,
    warnings: String,
}

#[wasm_bindgen]
impl Formatter {
    /// The `[fmt]` options. `lists`, `verbatims` and `noIndentEnvs` add to
    /// the defaults; `wrapChars` replaces them unless it is empty.
    #[wasm_bindgen(constructor)]
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        wrap: bool,
        wraplen: u32,
        wrapmin: Option<u32>,
        tabsize: u8,
        tabs: bool,
        format_tables: bool,
        lists: Vec<String>,
        verbatims: Vec<String>,
        no_indent_envs: Vec<String>,
        wrap_chars: String,
    ) -> Formatter {
        let mut options = FormatOptions {
            wrap,
            wraplen,
            wrapmin,
            tabsize,
            tabs,
            format_tables,
            ..FormatOptions::default()
        };
        options.lists.extend(lists);
        options.verbatims.extend(verbatims);
        options.no_indent_envs.extend(no_indent_envs);
        if !wrap_chars.is_empty() {
            options.wrap_chars = wrap_chars.chars().collect();
        }
        Formatter {
            options,
            inserted: String::new(),
            warnings: String::new(),
        }
    }

    /// The formatted text.
    pub fn format(&mut self, text: &str) -> String {
        let formatted = format_edits(text, &self.options);
        self.keep_warnings(&formatted);
        formatted.apply(text)
    }

    /// The edits that format `text`, as `[from, to, end]` triples in UTF-16
    /// units: replace `from..to` with `inserted().slice(start, end)`, where
    /// `start` is the previous edit's `end` (0 for the first). Sorted and
    /// disjoint.
    #[wasm_bindgen(js_name = formatEdits)]
    pub fn format_edits(&mut self, text: &str) -> Vec<u32> {
        let formatted = format_edits(text, &self.options);
        self.keep_warnings(&formatted);
        self.inserted.clear();
        let mut numbers = Vec::with_capacity(formatted.edits.len() * 3);
        let mut units = Utf16Offsets::new(text);
        for edit in &formatted.edits {
            let from = units.at(edit.from);
            let to = units.at(edit.to);
            // Inserted text is ASCII, so its UTF-16 length is its length.
            self.inserted.push_str(formatted.text(edit));
            numbers.extend([from, to, self.inserted.len() as u32]);
        }
        numbers
    }

    /// The replacement texts of the last `formatEdits`, one after another.
    pub fn inserted(&self) -> String {
        self.inserted.clone()
    }

    /// The last call's warnings, one per line: the line number (from 1), a
    /// tab, and the message.
    pub fn warnings(&self) -> String {
        self.warnings.clone()
    }
}

impl Formatter {
    fn keep_warnings(&mut self, formatted: &Formatted) {
        self.warnings.clear();
        for warning in &formatted.warnings {
            if !self.warnings.is_empty() {
                self.warnings.push('\n');
            }
            push_number(&mut self.warnings, warning.line);
            self.warnings.push('\t');
            self.warnings.push_str(warning.message);
        }
    }
}

fn push_number(out: &mut String, mut n: usize) {
    let mut digits = [0u8; 20];
    let mut i = digits.len();
    loop {
        i -= 1;
        digits[i] = b'0' + (n % 10) as u8;
        n /= 10;
        if n == 0 {
            break;
        }
    }
    for &digit in &digits[i..] {
        out.push(digit as char);
    }
}

/// UTF-16 offsets of increasing UTF-8 offsets into one text.
struct Utf16Offsets<'a> {
    text: &'a [u8],
    byte: usize,
    unit: u32,
}

impl<'a> Utf16Offsets<'a> {
    fn new(text: &'a str) -> Self {
        Self {
            text: text.as_bytes(),
            byte: 0,
            unit: 0,
        }
    }

    fn at(&mut self, byte: usize) -> u32 {
        for &b in &self.text[self.byte..byte] {
            self.unit += match b {
                0x80..=0xbf => 0,
                0xf0..=0xff => 2,
                _ => 1,
            };
        }
        self.byte = byte;
        self.unit
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edits_are_in_utf16_units() {
        let mut formatter = Formatter::new(
            true,
            80,
            None,
            2,
            false,
            false,
            Vec::new(),
            Vec::new(),
            Vec::new(),
            String::new(),
        );
        let text = "😀é\\begin{itemize}\n\\item x\n\\end{itemize}";
        let numbers = formatter.format_edits(text);
        let units: Vec<u16> = text.encode_utf16().collect();
        let inserted = formatter.inserted();
        let mut output: Vec<u16> = Vec::new();
        let (mut from, mut start) = (0, 0);
        for edit in numbers.chunks(3) {
            output.extend_from_slice(&units[from..edit[0] as usize]);
            output.extend(inserted[start..edit[2] as usize].encode_utf16());
            from = edit[1] as usize;
            start = edit[2] as usize;
        }
        output.extend_from_slice(&units[from..]);
        assert_eq!(String::from_utf16(&output).unwrap(), formatter.format(text));
    }

    #[test]
    fn numbers_warnings() {
        let mut formatter = Formatter::new(
            true,
            10,
            None,
            2,
            false,
            false,
            Vec::new(),
            Vec::new(),
            Vec::new(),
            String::new(),
        );
        formatter.format("x\nabcdefghijklmnop\n");
        assert_eq!(
            formatter.warnings(),
            "2\tThis line is too long and has nowhere to wrap."
        );
    }
}
