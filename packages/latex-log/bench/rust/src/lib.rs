//! Rust port of @texfolia/latex-log's parser, for the NAT-514 benchmark. It
//! follows src/parse.ts line by line, so both produce the same diagnostics;
//! bench/parity.ts checks that on every fixture.

use regex::Regex;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::OnceLock;
use wasm_bindgen::prelude::*;

// JavaScript's \s: ASCII whitespace, no-break and Unicode spaces, line and
// paragraph separators, and the byte order mark.
const JS_SPACE: &str = r"\t\n\x0B\x0C\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}";

/// Compiles a JavaScript regular expression (without lookaround or
/// backreferences) with JavaScript's meaning of \s, \S, \d, \w, \b and ".".
fn js(pattern: &str) -> Regex {
    let mut out = String::with_capacity(pattern.len() * 2);
    let mut in_class = false;
    let mut chars = pattern.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => {
                let next = chars.next().expect("dangling escape");
                match (next, in_class) {
                    ('s', true) => out.push_str(JS_SPACE),
                    ('s', false) => out.push_str(&format!("[{JS_SPACE}]")),
                    ('S', false) => out.push_str(&format!("[^{JS_SPACE}]")),
                    ('d', true) => out.push_str("0-9"),
                    ('d', false) => out.push_str("[0-9]"),
                    ('w', true) => out.push_str("0-9A-Za-z_"),
                    ('w', false) => out.push_str("[0-9A-Za-z_]"),
                    ('b', false) => out.push_str(r"(?-u:\b)"),
                    _ => {
                        out.push('\\');
                        out.push(next);
                    }
                }
            }
            '[' if !in_class => {
                in_class = true;
                out.push(c);
            }
            ']' if in_class => {
                in_class = false;
                out.push(c);
            }
            '.' if !in_class => out.push_str(r"[^\n\r\x{2028}\x{2029}]"),
            _ => out.push(c),
        }
    }
    Regex::new(&out.replace("(?i)", "(?i-u)")).unwrap_or_else(|e| panic!("{pattern}: {e}"))
}

fn is_js_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\x0B' | '\x0C' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202f}'
                | '\u{205f}'
                | '\u{3000}'
                | '\u{feff}'
    )
}

fn js_trim(s: &str) -> &str {
    s.trim_matches(is_js_space)
}

fn js_trim_start(s: &str) -> &str {
    s.trim_start_matches(is_js_space)
}

/// A regular expression with a cheap test that every match passes, so lines
/// that fail the test skip the regular expression.
struct Guarded {
    re: Regex,
    may: fn(&str) -> bool,
}

impl Guarded {
    fn is_match(&self, s: &str) -> bool {
        (self.may)(s) && self.re.is_match(s)
    }
    fn captures<'h>(&self, s: &'h str) -> Option<regex::Captures<'h>> {
        if (self.may)(s) {
            self.re.captures(s)
        } else {
            None
        }
    }
}

fn guard(re: Regex, may: fn(&str) -> bool) -> Guarded {
    Guarded { re, may }
}

/// A colon followed by a digit, which fileLineError's ":<line>:" needs.
fn has_colon_digit(s: &str) -> bool {
    s.as_bytes()
        .windows(2)
        .any(|w| w[0] == b':' && w[1].is_ascii_digit())
}

struct Patterns {
    starts_entry: Regex,
    unwrapped_line: Regex,
    path_start: Regex,
    has_space: Regex,
    extension: Regex,
    starts_with_digit: Regex,
    unquote_quotes: Regex,
    unquote_dot_slash: Regex,
    optional_files: Regex,
    file_line_error: Guarded,
    tex_error: Guarded,
    context_line: Guarded,
    warning_header: Guarded,
    bad_box: Guarded,
    missing_character: Guarded,
    no_file: Guarded,
    bibtex_error: Guarded,
    bibtex_warning: Guarded,
    bibtex_location: Guarded,
    bibtex_fatal: Guarded,
    biber_message: Guarded,
    biber_source: Guarded,
    biber_subsystem: Regex,
    biber_temp_copy: Regex,
    biber_file: Regex,
    package_error: Regex,
    indented: Guarded,
    indented_context: Regex,
    only_spaces: Regex,
    control_m: Regex,
    emergency_stop: Guarded,
    tex_context: Regex,
    runaway: Guarded,
    bibtex_skipped: Regex,
    latexmk_line: Guarded,
    classify_file: [Guarded; 4],
    package_or_class: Regex,
    font_not_found: Guarded,
    font_not_loadable: Guarded,
    undefined_cite: Guarded,
    undefined_ref: Guarded,
    hints: Vec<(Regex, &'static str)>,
    // projectFileResolver
    normalize_quotes: Regex,
    normalize_slashes: Regex,
    normalize_dot_slash: Regex,
    file_extension: Regex,
    drive_path: Regex,
}

fn patterns() -> &'static Patterns {
    static PATTERNS: OnceLock<Patterns> = OnceLock::new();
    PATTERNS.get_or_init(|| Patterns {
        starts_entry: js(r"^(?:l\.\d+ |! |(?:LaTeX|Package \S+|Class \S+) (?:Warning|Error|Info):|(?:Over|Under)full \\[hv]box )"),
        unwrapped_line: js(r"^(?:This is |Latexmk|Rule ')"),
        path_start: js(r"^(?:\.{1,2}/|/|~/|[A-Za-z]:[\\/])"),
        has_space: js(r"\s"),
        extension: js(r"\.[A-Za-z][\w-]*$"),
        starts_with_digit: js(r"^\d"),
        unquote_quotes: js(r#"^"(.*)"$"#),
        unquote_dot_slash: js(r"^(?:\./)+"),
        optional_files: js(r"(?i)\.(?:aux|toc|lof|lot|bbl|out|nav|snm|vrb|ind|gls|glo|acr|nls|brf|loa|lol|thm|xdy|run\.xml|bcf)$"),
        file_line_error: guard(js(r#"^(?:(error|warning):\s*)?("[^"]+"|[^:"]+?|[A-Za-z]:[^:"]+?):(\d+):(?:\d+:)?\s+(.*)$"#), has_colon_digit),
        tex_error: guard(js(r"^! (.*)$"), |s| s.starts_with("! ")),
        context_line: guard(js(r"^l\.(\d+)(?:\s(.*))?$"), |s| s.starts_with("l.")),
        warning_header: guard(js(r"^(LaTeX|LaTeX Font|LaTeX3|LaTeX NFSS|Package (\S+)|Class (\S+)|Module (\S+)|pdfTeX|XeTeX|LuaTeX|luaotfload) (?:[Ww]arning)(?: \([^)]*\))?:\s*(.*)$"), |s| s.contains("arning")),
        bad_box: guard(js(r"^(Over|Under)full \\[hv]box \([^)]*\)(?: in paragraph at lines (\d+)--(\d+)| in alignment at lines (\d+)--(\d+)| detected at line (\d+)| has occurred while \\output is active)?"), |s| s.contains("full \\")),
        missing_character: guard(js(r"^Missing character: (.*)$"), |s| s.starts_with("Missing character: ")),
        no_file: guard(js(r"^No file (.+)\.$"), |s| s.starts_with("No file ")),
        bibtex_error: guard(js(r"^(.*?)---(?:line (\d+) of file|while reading file) (.+)$"), |s| s.contains("---")),
        bibtex_warning: guard(js(r"^Warning--(.*)$"), |s| s.starts_with("Warning--")),
        bibtex_location: guard(js(r"^--line (\d+) of file (.+)$"), |s| s.starts_with("--line ")),
        bibtex_fatal: guard(js(r"^(?:I couldn't open (?:database |style |auxiliary )?file|I found no \\(?:bibdata|bibstyle|citation)|Illegal, another \\bib(?:data|style) command)"), |s| s.starts_with("I ") || s.starts_with("Illegal")),
        biber_message: guard(js(r"^(?:\[\d+\] [^>]*> )?(WARN|ERROR) - (.*)$"), |s| s.contains(" - ")),
        biber_source: guard(js(r"^(?:\[\d+\] [^>]*> )?INFO - (?:Found BibTeX data source|Looking for bibtex file) '([^']+)'"), |s| s.contains("INFO - ")),
        biber_subsystem: js(r"BibTeX subsystem: (.+?), line (\d+), "),
        biber_temp_copy: js(r"([^/]+\.bib)_\d+\.utf8$"),
        biber_file: js(r"(?:in file|Entry '[^']*' \() ?'?([^'()]+\.bib)'?"),
        package_error: js(r"^(?:Fatal )?(?:Package|Class|Module) (\S+) Error:"),
        indented: guard(js(r"^ {4,}\S"), |s| s.starts_with("    ")),
        indented_context: js(r"^\s*l\.\d"),
        only_spaces: js(r"^ *$"),
        control_m: js(r"\^\^M$"),
        emergency_stop: guard(js(r"^Emergency stop\.?$"), |s| s.starts_with("Emergency stop")),
        tex_context: js(r"^(?:<[^>]*>|\\\S|\s*$)"),
        runaway: guard(js(r"^Runaway (?:argument|definition|preamble|text)\?"), |s| s.starts_with("Runaway ")),
        bibtex_skipped: js(r"^(?: : |\(Error may have been on previous line\)|I'm skipping whatever remains)"),
        latexmk_line: guard(js(r"^(?:Latexmk|Rule '|Collected error summary)"), |s| s.starts_with("Latexmk") || s.starts_with("Rule '") || s.starts_with("Collected error summary")),
        classify_file: [
            guard(js(r#"File [`'"]([^'"]+)' not found"#), |s| s.contains("' not found")),
            guard(js(r#"I can't find file [`'"]([^'"]+)'"#), |s| s.contains("I can't find file ")),
            guard(js(r"^No file (.+)\.$"), |s| s.starts_with("No file ")),
            guard(js(r"I couldn't open (?:database |style |auxiliary )?file (\S+)"), |s| s.contains("I couldn't open ")),
        ],
        package_or_class: js(r"\.(?:sty|cls)$"),
        font_not_found: guard(js(r#"The font "([^"]+)" cannot be found"#), |s| s.contains("cannot be found")),
        font_not_loadable: guard(js(r"Font \\?[^=\s]+=(?:name:|file:)?([^:;\s]+).*? not loadable"), |s| s.contains(" not loadable")),
        undefined_cite: guard(js(r#"Citation [`'"].*' (?:on page \S+ )?undefined|didn't find a database entry|There were undefined citations"#), |s| s.contains("undefined") && s.contains("Citation ") || s.contains("didn't find a database entry") || s.contains("There were undefined citations")),
        undefined_ref: guard(js(r#"Reference [`'"].*' (?:on page \S+ )?undefined|There were undefined references"#), |s| s.contains("undefined") && (s.contains("Reference ") || s.contains("There were undefined references"))),
        hints: vec![
            (js(r"Undefined control sequence"), "A command is misspelled, or the package that defines it isn't loaded. The undefined command is the last one on the error's source line."),
            (js(r"Missing \$ inserted"), "A math-only character or command, such as _, ^ or \\alpha, is outside math mode. Put it inside $...$, or escape it in text, as in \\_."),
            (js(r"Display math should end with \$\$"), "A display equation is closed with the wrong delimiter. Close \\[ with \\], and $$ with $$."),
            (js(r"Environment (\S+) undefined"), "The environment's name is misspelled, or the package that defines it isn't loaded."),
            (js(r"\\begin\{[^}]*\} on input line \d+ ended by \\end\{"), "The \\begin and \\end don't match. Check for a missing or misspelled \\end, or environments closed in the wrong order."),
            (js(r"\\begin\{document\} ended by \\end\{"), "An \\end has no matching \\begin."),
            (js(r"Missing \\begin\{document\}"), "Text or a command that typesets something is in the preamble. Move it after \\begin{document}."),
            (js(r"Missing \} inserted|Extra \}, or forgotten|Too many \}'s|Missing \{ inserted"), "The braces are unbalanced. Check that every { has a matching }."),
            (js(r"Paragraph ended before \\\S+ was complete"), "A command's argument has a blank line in it, or is missing its closing brace."),
            (js(r"Runaway argument"), "A command's argument is missing its closing brace."),
            (js(r"Misplaced alignment tab character &"), "An & is outside a table or alignment. To print an ampersand, write \\&."),
            (js(r"Extra alignment tab has been changed to \\cr"), "A table row has more cells than the column specification allows. Add a column, or remove an &."),
            (js(r"There's no line here to end"), "A \\\\ line break is where no line is being typeset, such as after a blank line or at the start of a paragraph."),
            (js(r"Double (?:super|sub)script"), "Two ^ or _ apply to the same thing. Group them with braces, as in x^{a^b}."),
            (js(r"File `[^']+\.(?:sty|cls)' not found"), "The package or class isn't installed, or its name is misspelled."),
            (js(r"File `[^']+' not found|I can't find file|No file \S+\.tex\b"), "The file doesn't exist at that path. Paths are relative to the main file's folder, and are case-sensitive."),
            (js(r#"The font "[^"]+" cannot be found|Font \S+ .*not loadable"#), "The font isn't installed under that name. Check its spelling, or choose an installed font."),
            (js(r"Option clash for package"), "The package is loaded twice with different options. Load it once, with all the options together."),
            (js(r"Command \\\S+ already defined"), "Two packages, or a package and the document, define a command with the same name."),
            (js(r"Can be used only in preamble"), "This command must come before \\begin{document}."),
            (js(r"Illegal unit of measure"), "A length is missing its unit, such as pt, cm or em."),
            (js(r"Missing number, treated as zero"), "A command expected a number or a length but didn't find one."),
            (js(r"Lonely \\item"), "An \\item is outside a list. Put it inside itemize, enumerate or description."),
            (js(r"Citation .* undefined|didn't find a database entry"), "The citation key isn't in the bibliography files, or the bibliography hasn't been processed yet."),
            (js(r"Reference .* undefined"), "No \\label has this name, or the document needs another run to resolve it."),
            (js(r"Label .* multiply defined"), "Two \\label commands use the same name."),
            (js(r"Overfull \\hbox"), "A line sticks out into the margin. Rephrase it, allow hyphenation, or shrink the content."),
            (js(r"Emergency stop|job aborted"), "TeX stopped early. Fix the first error above this one."),
        ],
        normalize_quotes: Regex::new(r#"^"|"$"#).unwrap(),
        normalize_slashes: Regex::new(r"/{2,}").unwrap(),
        normalize_dot_slash: Regex::new(r"(^|/)(?:\./)+").unwrap(),
        file_extension: Regex::new(r"\.[^/.]+$").unwrap(),
        drive_path: Regex::new(r"^[A-Za-z]:/").unwrap(),
    })
}

/// LatexLogDiagnostic. Absent fields are left out of its JSON.
#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub severity: &'static str,
    pub kind: &'static str,
    pub source: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "js_number")]
    pub line: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "js_number")]
    pub end_line: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub package: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub missing: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<&'static str>,
}

/// Writes whole numbers without ".0", as JSON.stringify does.
fn js_number<S: serde::Serializer>(value: &Option<f64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        Some(n) if n.fract() == 0.0 && n.abs() < 1e15 => serializer.serialize_i64(*n as i64),
        Some(n) => serializer.serialize_f64(*n),
        None => serializer.serialize_none(),
    }
}

impl Diagnostic {
    fn new(
        severity: &'static str,
        kind: &'static str,
        source: &'static str,
        message: String,
    ) -> Self {
        Diagnostic {
            severity,
            kind,
            source,
            message,
            path: None,
            line: None,
            end_line: None,
            package: None,
            missing: None,
            context: None,
            hint: None,
        }
    }
}

pub fn hint_for(message: &str) -> Option<&'static str> {
    patterns()
        .hints
        .iter()
        .find(|(pattern, _)| pattern.is_match(message))
        .map(|(_, hint)| *hint)
}

// ---- projectFileResolver -------------------------------------------------

fn normalize_path(path: &str) -> String {
    let p = patterns();
    let path = p.normalize_quotes.replace_all(path, "");
    let path = path.replace('\\', "/");
    let path = p.normalize_slashes.replace_all(&path, "/");
    p.normalize_dot_slash.replace_all(&path, "$1").into_owned()
}

fn collapse(path: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            ".." => {
                parts.pop()?;
            }
            "." => {}
            _ => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

pub struct ProjectFileResolver {
    known: std::collections::HashSet<String>,
    stems: HashMap<String, Option<String>>,
    base: String,
}

impl ProjectFileResolver {
    pub fn new(paths: &[String], main_file: Option<&str>) -> Self {
        let p = patterns();
        let mut known = std::collections::HashSet::new();
        let mut stems: HashMap<String, Option<String>> = HashMap::new();
        for path in paths {
            known.insert(path.clone());
            let stem = p.file_extension.replace(path, "").into_owned();
            let value = if stems.contains_key(&stem) {
                None
            } else {
                Some(path.clone())
            };
            stems.insert(stem, value);
        }
        let main = main_file.map(normalize_path).unwrap_or_default();
        let base = main
            .rfind('/')
            .map(|i| main[..i].to_string())
            .unwrap_or_default();
        ProjectFileResolver { known, stems, base }
    }

    fn lookup(&self, path: &str) -> Option<String> {
        if self.known.contains(path) {
            return Some(path.to_string());
        }
        self.stems.get(path).cloned().flatten()
    }

    pub fn resolve(&self, raw: &str) -> Option<String> {
        let path = normalize_path(js_trim(raw));
        if path.is_empty() {
            return None;
        }
        if !path.starts_with('/') && !patterns().drive_path.is_match(&path) {
            let joined = if self.base.is_empty() {
                path.clone()
            } else {
                format!("{}/{}", self.base, path)
            };
            if let Some(found) = collapse(&joined).and_then(|relative| self.lookup(&relative)) {
                return Some(found);
            }
        }
        // Absolute paths end with the project path, after the build folder.
        for (offset, _) in path.match_indices('/') {
            if let Some(found) = self.lookup(&path[offset + 1..]) {
                return Some(found);
            }
        }
        None
    }
}

// ---- parseLatexLog -------------------------------------------------------

pub struct Options<'a> {
    pub resolver: Option<&'a ProjectFileResolver>,
    pub main_file: Option<String>,
    /// TeX's max_print_line: None detects it, Some(0) turns unwrapping off.
    pub line_width: Option<usize>,
    pub hints: bool,
}

const DEFAULT_LINE_WIDTH: usize = 79;

/// A line's columns as UTF-16 code units (JavaScript's length), bytes
/// (pdfTeX) and characters (XeTeX).
fn columns(line: &str) -> [usize; 3] {
    let mut chars = 0;
    let mut utf16 = 0;
    for c in line.chars() {
        chars += 1;
        utf16 += c.len_utf16();
    }
    [utf16, line.len(), chars]
}

fn utf16_len(s: &str) -> usize {
    s.chars().map(char::len_utf16).sum()
}

/// The byte offset of UTF-16 offset `n` in `s`, as slice(0, n) cuts it.
fn utf16_offset(s: &str, n: usize) -> usize {
    let mut units = 0;
    for (i, c) in s.char_indices() {
        if units >= n {
            return i;
        }
        units += c.len_utf16();
    }
    s.len()
}

fn unwrap<'a>(lines: &[&'a str], width: usize) -> Vec<std::borrow::Cow<'a, str>> {
    let p = patterns();
    let full = |line: &str, index: usize| {
        let Some(next) = lines.get(index + 1) else {
            return false;
        };
        let cols = columns(line);
        (cols[0] as f64) >= width as f64 / 4.0
            && cols.iter().any(|&n| n == width || n == width + 1)
            && !line.ends_with("...")
            && !p.starts_entry.is_match(next)
    };
    let mut result = Vec::with_capacity(lines.len());
    let mut buffer: Option<String> = None;
    for (index, line) in lines.iter().enumerate() {
        if full(line, index) {
            buffer.get_or_insert_with(String::new).push_str(line);
        } else if let Some(mut joined) = buffer.take() {
            joined.push_str(line);
            result.push(std::borrow::Cow::Owned(joined));
        } else {
            result.push(std::borrow::Cow::Borrowed(*line));
        }
    }
    if let Some(joined) = buffer {
        result.push(std::borrow::Cow::Owned(joined));
    }
    result
}

fn looks_like_path(text: &str) -> bool {
    let p = patterns();
    if text.is_empty() {
        return false;
    }
    if p.path_start.is_match(text) {
        return true;
    }
    !p.has_space.is_match(text) && p.extension.is_match(text) && !p.starts_with_digit.is_match(text)
}

fn unquote(path: &str) -> String {
    let p = patterns();
    let path = p.unquote_quotes.replace(path, "$1");
    p.unquote_dot_slash.replace(&path, "").into_owned()
}

fn number(digits: &str) -> f64 {
    digits.parse::<f64>().unwrap_or(f64::NAN)
}

/// Collapses runs of whitespace to one space and trims the ends, as
/// message.replace(/\s+/g, " ").trim() does.
fn tidy(message: &str) -> String {
    let mut out = String::with_capacity(message.len());
    let mut space = false;
    for c in message.chars() {
        if is_js_space(c) {
            space = true;
            continue;
        }
        if space && !out.is_empty() {
            out.push(' ');
        }
        space = false;
        out.push(c);
    }
    out
}

fn classify(message: &str, fallback: &'static str) -> (&'static str, Option<String>) {
    let p = patterns();
    for pattern in &p.classify_file {
        if let Some(c) = pattern.captures(message) {
            let missing = c[1].to_string();
            let kind = if p.package_or_class.is_match(&missing) {
                "missing-package"
            } else {
                "missing-file"
            };
            return (kind, Some(missing));
        }
    }
    if let Some(c) = p
        .font_not_found
        .captures(message)
        .or_else(|| p.font_not_loadable.captures(message))
    {
        return ("missing-font", Some(c[1].to_string()));
    }
    if message.starts_with("Missing character:") {
        return ("missing-character", None);
    }
    if p.undefined_cite.is_match(message) {
        return ("undefined-citation", None);
    }
    if p.undefined_ref.is_match(message) {
        return ("undefined-reference", None);
    }
    (fallback, None)
}

fn digits_end(text: &[u8], mut start: usize) -> usize {
    while start < text.len() && text[start].is_ascii_digit() {
        start += 1;
    }
    start
}

/// Matches /(?:on input line|on line|at lines?|line) (\d+)(?:--(\d+))?/ by
/// hand: the first "line <n>" or "at lines <n>", with an optional "--<m>".
/// The alternatives all end at the same "line", so the leftmost match is the
/// one at the first "line" that is followed by a number.
fn line_from_text(text: &str) -> (Option<f64>, Option<f64>) {
    let b = text.as_bytes();
    let mut from = 0;
    while let Some(offset) = text[from..].find("line") {
        let i = from + offset;
        let mut j = i + 4;
        if j < b.len() && b[j] == b's' && i >= 3 && &b[i - 3..i] == b"at " {
            j += 1;
        }
        if j + 1 < b.len() && b[j] == b' ' && b[j + 1].is_ascii_digit() {
            let e = digits_end(b, j + 1);
            let end = (b.len() > e + 2 && &b[e..e + 2] == b"--" && b[e + 2].is_ascii_digit())
                .then(|| number(&text[e + 2..digits_end(b, e + 2)]));
            return (Some(number(&text[j + 1..e])), end);
        }
        from = i + 1;
    }
    (None, None)
}

struct ErrorStart {
    message: String,
    file: Option<String>,
    line: Option<f64>,
    severity: &'static str,
}

#[derive(PartialEq, Eq, Hash)]
struct Key {
    path: Option<String>,
    line: Option<u64>,
    severity: &'static str,
    message: String,
}

struct Parser<'a> {
    lines: Vec<std::borrow::Cow<'a, str>>,
    options: &'a Options<'a>,
    stack: Vec<Option<String>>,
    resolved: HashMap<String, Option<String>>,
    results: Vec<Diagnostic>,
    index: HashMap<Key, usize>,
}

impl<'a> Parser<'a> {
    fn line(&self, index: usize) -> &str {
        &self.lines[index]
    }

    fn resolve(&self, raw: &str) -> Option<String> {
        let path = unquote(raw);
        match self.options.resolver {
            Some(resolver) => resolver.resolve(&path),
            None => Some(path),
        }
    }

    fn current_path(&mut self) -> Option<String> {
        for i in (0..self.stack.len()).rev() {
            let Some(raw) = &self.stack[i] else { continue };
            if let Some(found) = self.resolved.get(raw) {
                return found.clone();
            }
            let raw = raw.clone();
            let found = self.resolve(&raw);
            self.resolved.insert(raw, found.clone());
            return found;
        }
        self.options.main_file.clone()
    }

    /// Follows the files TeX opens and closes on a line, as the regular
    /// expression /\((?:("[^"]*")|([^()\s"]*))|\)/g does.
    fn track(&mut self, line: &str) {
        let bytes = line.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            match bytes[i] {
                b')' => {
                    self.stack.pop();
                    i += 1;
                }
                b'(' => {
                    if bytes.get(i + 1) == Some(&b'"') {
                        if let Some(end) = line[i + 2..].find('"') {
                            let name = &line[i + 1..i + 3 + end];
                            self.stack
                                .push(looks_like_path(name).then(|| name.to_string()));
                            i += 3 + end;
                            continue;
                        }
                    }
                    let rest = &line[i + 1..];
                    let length = rest
                        .find(|c: char| c == '(' || c == ')' || c == '"' || is_js_space(c))
                        .unwrap_or(rest.len());
                    let name = &rest[..length];
                    self.stack
                        .push(looks_like_path(name).then(|| name.to_string()));
                    i += 1 + length;
                }
                _ => i += 1,
            }
        }
    }

    fn add(&mut self, mut d: Diagnostic) {
        if let Some(line) = d.line {
            if !(line.fract() == 0.0 && line >= 1.0 && line <= 9007199254740991.0) {
                d.line = None;
            }
        }
        if self.options.hints {
            d.hint = hint_for(&d.message);
        }
        let key = Key {
            path: d.path.clone(),
            line: d.line.map(|l| l as u64),
            severity: d.severity,
            message: d
                .message
                .strip_suffix('.')
                .unwrap_or(&d.message)
                .to_string(),
        };
        if let Some(&existing) = self.index.get(&key) {
            let existing = &mut self.results[existing];
            if existing.context.is_none() && d.context.is_some() {
                existing.context = d.context;
            }
            return;
        }
        self.index.insert(key, self.results.len());
        self.results.push(d);
    }

    fn continuation(&self, start: usize, name: &str) -> (String, usize) {
        let p = patterns();
        let prefix = format!("({name})");
        let mut parts: Vec<&str> = Vec::new();
        let mut index = start;
        while index < self.lines.len() && parts.len() < 20 {
            let line = self.line(index);
            if !name.is_empty() {
                if let Some(rest) = line.strip_prefix(&prefix) {
                    let trimmed = js_trim_start(rest);
                    if trimmed.len() < rest.len() {
                        parts.push(trimmed);
                        index += 1;
                        continue;
                    }
                }
            }
            if p.indented.is_match(line) && !p.indented_context.is_match(line) {
                parts.push(line);
                index += 1;
                continue;
            }
            break;
        }
        (parts.join(" "), index)
    }

    fn error_start(&self, line: &str) -> Option<ErrorStart> {
        let p = patterns();
        if let Some(c) = p.file_line_error.captures(line) {
            if looks_like_path(&c[2]) {
                let severity = if c.get(1).map(|m| m.as_str()) == Some("warning") {
                    "warning"
                } else {
                    "error"
                };
                return Some(ErrorStart {
                    message: c[4].to_string(),
                    file: Some(c[2].to_string()),
                    line: Some(number(&c[3])),
                    severity,
                });
            }
        }
        p.tex_error.captures(line).map(|c| ErrorStart {
            message: js_trim(&c[1]).to_string(),
            file: None,
            line: None,
            severity: "error",
        })
    }

    /// (line, context, end)
    fn error_context(&self, start: usize) -> (Option<f64>, Option<String>, usize) {
        let p = patterns();
        let mut index = start;
        while index < self.lines.len() && index < start + 40 {
            let text = self.line(index);
            if let Some(c) = p.context_line.captures(text) {
                let before = c.get(2).map_or("", |m| m.as_str());
                let next: &str = self.lines.get(index + 1).map_or("", |l| l);
                let cut = utf16_offset(next, utf16_len(text));
                let after = if p.only_spaces.is_match(&next[..cut]) {
                    &next[cut..]
                } else {
                    js_trim_start(next)
                };
                let joined = format!("{before}{after}");
                let context = js_trim(&p.control_m.replace(&joined, "")).to_string();
                return (
                    Some(number(&c[1])),
                    (!context.is_empty()).then_some(context),
                    index + 2,
                );
            }
            let stop = self.error_start(text);
            if stop.is_some() || p.warning_header.is_match(text) {
                if let Some(stop) = stop {
                    if p.emergency_stop.is_match(&stop.message) {
                        let line = match stop.line {
                            Some(line) if line != 0.0 && !line.is_nan() => Some(line),
                            _ => self.error_context(index + 1).0,
                        };
                        return (line, None, index);
                    }
                }
                return (None, None, index);
            }
            index += 1;
        }
        (None, None, self.skip_tex_context(start))
    }

    fn skip_tex_context(&self, start: usize) -> usize {
        let mut index = start;
        while index < self.lines.len() && patterns().tex_context.is_match(self.line(index)) {
            index += 1;
        }
        index
    }

    fn tex_error_at(&mut self, index: usize, start: ErrorStart) -> usize {
        let p = patterns();
        let package = p
            .package_error
            .captures(&start.message)
            .map(|c| c[1].to_string());
        let (more, more_end) = self.continuation(index + 1, package.as_deref().unwrap_or("LaTeX"));
        let (context_line, context, context_end) = self.error_context(more_end);
        if start.message.starts_with("==>") {
            return context_end;
        }
        let text = tidy(&format!("{} {}", start.message, more));
        let (kind, missing) = classify(&text, start.severity);
        let path = match &start.file {
            Some(file) => self.resolve(file),
            None => self.current_path(),
        };
        let mut d = Diagnostic::new(start.severity, kind, "tex", text);
        d.path = path;
        d.line = start.line.or(context_line);
        d.package = package;
        d.missing = missing;
        d.context = context;
        self.add(d);
        context_end.max(more_end)
    }
}

pub fn parse_latex_log(log: &str, options: &Options) -> Vec<Diagnostic> {
    let p = patterns();
    let raw: Vec<&str> = log
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .collect();
    let width = match options.line_width {
        Some(0) => None,
        Some(width) => Some(width),
        None => {
            let unwrapped = raw.iter().any(|line| {
                line.len() > DEFAULT_LINE_WIDTH + 1
                    && !p.unwrapped_line.is_match(line)
                    && columns(line).iter().all(|&n| n > DEFAULT_LINE_WIDTH + 1)
            });
            (!unwrapped).then_some(DEFAULT_LINE_WIDTH)
        }
    };
    let lines = match width {
        Some(width) => unwrap(&raw, width),
        None => raw
            .iter()
            .map(|line| std::borrow::Cow::Borrowed(*line))
            .collect(),
    };
    let mut parser = Parser {
        lines,
        options,
        stack: Vec::new(),
        resolved: HashMap::new(),
        results: Vec::new(),
        index: HashMap::new(),
    };

    let mut bib_source: Option<String> = None;
    let mut index = 0;
    while index < parser.lines.len() {
        let line = parser.lines[index].clone();
        let line: &str = &line;

        if let Some(start) = parser.error_start(line) {
            index = parser.tex_error_at(index, start);
            continue;
        }

        if p.runaway.is_match(line) {
            index += 2;
            continue;
        }

        if let Some(c) = p.warning_header.captures(line) {
            let owner = c
                .get(2)
                .or_else(|| c.get(3))
                .or_else(|| c.get(4))
                .map(|m| m.as_str().to_string());
            let name = match &owner {
                Some(owner) => owner.clone(),
                None if &c[1] == "LaTeX Font" => "Font".to_string(),
                None => c[1].to_string(),
            };
            let (more, end) = parser.continuation(index + 1, &name);
            let message = tidy(&format!("{line} {more}"));
            let (kind, missing) = classify(&message, "warning");
            let (at, end_line) = line_from_text(&message);
            let mut d = Diagnostic::new("warning", kind, "tex", message);
            d.path = parser.current_path();
            d.line = at;
            d.end_line = end_line;
            d.package = owner;
            d.missing = missing;
            parser.add(d);
            index = end;
            continue;
        }

        if let Some(c) = p.bad_box.captures(line) {
            let start = c
                .get(2)
                .or_else(|| c.get(4))
                .or_else(|| c.get(6))
                .map(|m| m.as_str());
            let end = c.get(3).or_else(|| c.get(5)).map(|m| m.as_str());
            let severity = if &c[1] == "Over" { "warning" } else { "info" };
            let mut d = Diagnostic::new(severity, "bad-box", "tex", tidy(&c[0]));
            d.path = parser.current_path();
            d.line = start.map(number);
            d.end_line = match end {
                Some(end) if Some(end) != start => Some(number(end)),
                _ => None,
            };
            parser.add(d);
            index += 1;
            let mut skipped = 0;
            while index < parser.lines.len()
                && !js_trim(parser.line(index)).is_empty()
                && skipped < 200
            {
                index += 1;
                skipped += 1;
            }
            continue;
        }

        if p.missing_character.is_match(line) {
            let mut d = Diagnostic::new(
                "warning",
                "missing-character",
                "tex",
                js_trim(line).to_string(),
            );
            d.path = parser.current_path();
            parser.add(d);
            index += 1;
            continue;
        }

        if let Some(c) = p.no_file.captures(line) {
            if !p.optional_files.is_match(&c[1]) {
                let mut d =
                    Diagnostic::new("warning", "missing-file", "tex", js_trim(line).to_string());
                d.path = parser.current_path();
                d.missing = Some(c[1].to_string());
                parser.add(d);
            }
            index += 1;
            continue;
        }

        if let Some(c) = p.bibtex_error.captures(line) {
            let message = match c.get(1).map(|m| m.as_str()) {
                Some(m) if !m.is_empty() => m.to_string(),
                _ if index > 0 => parser.line(index - 1).to_string(),
                _ => String::new(),
            };
            let mut d = Diagnostic::new("error", "error", "bibtex", tidy(&message));
            d.path = parser.resolve(&c[3]);
            d.line = c.get(2).map(|m| number(m.as_str()));
            parser.add(d);
            index += 1;
            while index < parser.lines.len() && p.bibtex_skipped.is_match(parser.line(index)) {
                index += 1;
            }
            continue;
        }

        if let Some(c) = p.bibtex_warning.captures(line) {
            let next: &str = parser.lines.get(index + 1).map_or("", |l| l);
            let location = p
                .bibtex_location
                .captures(next)
                .map(|w| (w[1].to_string(), w[2].to_string()));
            let message = tidy(&c[1]);
            let (kind, _) = classify(&message, "warning");
            let mut d = Diagnostic::new("warning", kind, "bibtex", message);
            if let Some((digits, file)) = &location {
                d.path = parser.resolve(file);
                d.line = Some(number(digits));
            }
            parser.add(d);
            index += if location.is_some() { 2 } else { 1 };
            continue;
        }

        if p.bibtex_fatal.is_match(line) {
            let message = tidy(line);
            let (_, missing) = classify(&message, "error");
            let kind = if missing.is_some() {
                "missing-file"
            } else {
                "error"
            };
            let mut d = Diagnostic::new("error", kind, "bibtex", message);
            d.missing = missing;
            parser.add(d);
            index += 1;
            continue;
        }

        if let Some(c) = p.biber_source.captures(line) {
            bib_source = Some(c[1].to_string());
            index += 1;
            continue;
        }

        if let Some(c) = p.biber_message.captures(line) {
            let mut message = tidy(&c[2]);
            let mut at = None;
            let file = if let Some(s) = p.biber_subsystem.captures(&message.clone()) {
                let file = s[1].to_string();
                let original = p
                    .biber_temp_copy
                    .captures(&file)
                    .map(|m| m[1].to_string())
                    .or_else(|| bib_source.clone());
                if let Some(original) = &original {
                    message = message.replacen(&file, original, 1);
                }
                at = Some(number(&s[2]));
                original
            } else {
                p.biber_file.captures(&message).map(|m| m[1].to_string())
            };
            let severity = if &c[1] == "ERROR" { "error" } else { "warning" };
            let (kind, _) = classify(&message, severity);
            let mut d = Diagnostic::new(severity, kind, "biber", message);
            d.path = file.and_then(|file| parser.resolve(&file));
            d.line = at;
            parser.add(d);
            index += 1;
            continue;
        }

        if line.contains(['(', ')']) && !p.latexmk_line.is_match(line) {
            parser.track(line);
        }
        index += 1;
    }
    parser.results
}

// ---- WASM entry points ---------------------------------------------------

/// Parses a log and returns the diagnostics as JSON, which JavaScript reads
/// with JSON.parse.
#[wasm_bindgen]
pub fn parse(log: &str, paths: Vec<String>, main_file: &str, hints: bool) -> String {
    let resolver = ProjectFileResolver::new(&paths, Some(main_file));
    let options = Options {
        resolver: Some(&resolver),
        main_file: (!main_file.is_empty()).then(|| main_file.to_string()),
        line_width: None,
        hints,
    };
    serde_json::to_string(&parse_latex_log(log, &options)).unwrap()
}

/// Compiles the regular expressions, so the first parse doesn't pay for it.
#[wasm_bindgen]
pub fn init() {
    patterns();
}
