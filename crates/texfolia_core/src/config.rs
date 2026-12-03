//! Parsing and validation for texfolia.toml.
use std::collections::BTreeMap;

use regex::Regex;
use serde::Serialize;
use toml::{
    Spanned,
    de::{DeTable, DeValue},
};

use crate::{
    Diagnostic, RuleLevel, Span,
    diagnostics::{LineIndex, Location},
};

pub const CONFIG_FILENAME: &str = "texfolia.toml";

#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
pub struct Config {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compile: Option<CompileConfig>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fmt: Option<FmtConfig>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lint: Option<LintConfig>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spelling: Option<SpellingConfig>,
}

/// `[compile]`: what Texfolia compiles, and with which engine.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
pub struct CompileConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub main: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub engine: Option<Engine>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Pdflatex,
    Xelatex,
    Lualatex,
}

/// `[spelling]`: how the editor checks spelling and grammar.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
pub struct SpellingConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grammar: Option<bool>,
}

/// The languages `[spelling]` can check, as BCP 47 tags, or `off`.
pub const SPELLING_LANGUAGES: [&str; 4] = ["en-US", "en-GB", "en-CA", "off"];

#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct FmtConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrap: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wraplen: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrapmin: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tabsize: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tabchar: Option<TabChar>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format_tables: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lists: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verbatims: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub no_indent_envs: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrap_chars: Option<Vec<char>>,
}

impl FmtConfig {
    /// Fill in the tex-fmt defaults after parsing the project's overrides.
    pub fn with_defaults(mut self) -> Self {
        let wraplen = *self.wraplen.get_or_insert(80);
        self.wrapmin
            .get_or_insert(if wraplen < 50 { wraplen } else { wraplen - 10 });
        self.wrap.get_or_insert(true);
        self.tabsize.get_or_insert(2);
        self.tabchar.get_or_insert(TabChar::Space);
        self.format_tables.get_or_insert(false);
        self.lists.get_or_insert_with(Vec::new);
        self.verbatims.get_or_insert_with(Vec::new);
        self.no_indent_envs.get_or_insert_with(Vec::new);
        self.wrap_chars.get_or_insert_with(|| vec![' ']);
        self
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TabChar {
    Space,
    Tab,
}

#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
pub struct LintConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rules: Option<BTreeMap<String, RuleLevel>>,
}

#[derive(Debug, Serialize)]
pub struct ParseConfigResult {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config: Option<Config>,
    pub diagnostics: Vec<Diagnostic>,
}

pub fn parse_config(text: &str, path: Option<&str>) -> ParseConfigResult {
    let path = path.unwrap_or(CONFIG_FILENAME);
    let source = text.as_bytes();
    let index = LineIndex::new(source);
    let table = match DeTable::parse(text) {
        Ok(table) => table,
        Err(error) => {
            let (message, offset) = toml_error(text, &error);
            let (line, column) = index.position(source, offset);
            return ParseConfigResult {
                config: None,
                diagnostics: vec![config_diagnostic(
                    "invalid-toml",
                    format!("Invalid TOML document: {message}"),
                    path,
                    Location {
                        line,
                        column: Some(column),
                        end_line: None,
                        end_column: None,
                    },
                )],
            };
        }
    };
    let table = table.get_ref();
    if let Some(offset) = large_integer(table.values()) {
        let (line, column) = index.position(source, offset);
        return ParseConfigResult {
            config: None,
            diagnostics: vec![config_diagnostic(
                "invalid-toml",
                "Invalid TOML document: integer value cannot be represented losslessly".into(),
                path,
                Location {
                    line,
                    column: Some(column),
                    end_line: None,
                    end_column: None,
                },
            )],
        };
    }
    let mut reader = Reader {
        text,
        index,
        path,
        diagnostics: Vec::new(),
    };
    let compile = reader
        .table(table, &["compile"])
        .map(|table| reader.compile(table));
    let fmt = reader.table(table, &["fmt"]).map(|table| reader.fmt(table));
    let lint = reader
        .table(table, &["lint"])
        .map(|table| reader.lint(table));
    let spelling = reader
        .table(table, &["spelling"])
        .map(|table| reader.spelling(table));
    reader.unknown(table, &[], &["compile", "fmt", "lint", "spelling"]);
    ParseConfigResult {
        config: reader.diagnostics.is_empty().then_some(Config {
            compile,
            fmt,
            lint,
            spelling,
        }),
        diagnostics: reader.diagnostics,
    }
}

type Value<'a> = &'a DeValue<'a>;

fn large_integer<'a, 'input: 'a>(
    values: impl IntoIterator<Item = &'a Spanned<DeValue<'input>>>,
) -> Option<usize> {
    values
        .into_iter()
        .filter_map(|value| match value.get_ref() {
            DeValue::Integer(integer)
                if i128::from_str_radix(integer.as_str(), integer.radix())
                    .map_or(true, |number| number.unsigned_abs() > 9_007_199_254_740_991) =>
            {
                Some(value.span().start)
            }
            DeValue::Array(array) => large_integer(array),
            DeValue::Table(table) => large_integer(table.values()),
            _ => None,
        })
        .min()
}

fn lookup<'a>(table: &'a DeTable<'a>, key: &str) -> Option<Value<'a>> {
    table
        .iter()
        .find(|(name, _)| name.get_ref().as_ref() == key)
        .map(|(_, value)| value.get_ref())
}

struct Reader<'a> {
    text: &'a str,
    index: LineIndex,
    path: &'a str,
    diagnostics: Vec<Diagnostic>,
}

impl Reader<'_> {
    fn compile(&mut self, table: &DeTable<'_>) -> CompileConfig {
        let main = lookup(table, "main").and_then(|value| {
            let path = ["compile", "main"];
            let main = self.string(&path, value)?;
            if !is_relative_config_path(main) || !main.ends_with(".tex") {
                self.invalid(&path, "Use a .tex file, relative to texfolia.toml");
            }
            Some(main.to_owned())
        });
        let engine = lookup(table, "engine").and_then(|value| match value.as_str() {
            Some("pdflatex") => Some(Engine::Pdflatex),
            Some("xelatex") => Some(Engine::Xelatex),
            Some("lualatex") => Some(Engine::Lualatex),
            _ => {
                self.invalid_type(
                    &["compile", "engine"],
                    r#"("pdflatex" | "xelatex" | "lualatex")"#,
                    value,
                );
                None
            }
        });
        self.unknown(table, &["compile"], &["main", "engine"]);
        CompileConfig { main, engine }
    }

    fn spelling(&mut self, table: &DeTable<'_>) -> SpellingConfig {
        let language = lookup(table, "language").and_then(|value| {
            match value
                .as_str()
                .filter(|text| SPELLING_LANGUAGES.contains(text))
            {
                Some(language) => Some(language.to_owned()),
                None => {
                    self.invalid_type(
                        &["spelling", "language"],
                        r#"("en-US" | "en-GB" | "en-CA" | "off")"#,
                        value,
                    );
                    None
                }
            }
        });
        let grammar = self.boolean(table, "spelling", "grammar");
        self.unknown(table, &["spelling"], &["language", "grammar"]);
        SpellingConfig { language, grammar }
    }

    fn fmt(&mut self, table: &DeTable<'_>) -> FmtConfig {
        let fmt = FmtConfig {
            wrap: self.boolean(table, "fmt", "wrap"),
            wraplen: self.integer(table, "wraplen", u32::MAX),
            wrapmin: self.integer(table, "wrapmin", u32::MAX),
            tabsize: self
                .integer(table, "tabsize", u32::from(u8::MAX))
                .map(|n| n as u8),
            tabchar: lookup(table, "tabchar").and_then(|value| match value.as_str() {
                Some("space") => Some(TabChar::Space),
                Some("tab") => Some(TabChar::Tab),
                _ => {
                    self.invalid_type(&["fmt", "tabchar"], r#"("space" | "tab")"#, value);
                    None
                }
            }),
            format_tables: self.boolean(table, "fmt", "format-tables"),
            lists: self.environments(table, "lists"),
            verbatims: self.environments(table, "verbatims"),
            no_indent_envs: self.environments(table, "no-indent-envs"),
            wrap_chars: self.array(table, "wrap-chars", |reader, path, value| {
                let text = reader.string(path, value)?;
                if text.encode_utf16().count() == 1 {
                    text.chars().next()
                } else {
                    reader.invalid(path, "Use single characters");
                    None
                }
            }),
        };
        self.unknown(
            table,
            &["fmt"],
            &[
                "wrap",
                "wraplen",
                "wrapmin",
                "tabsize",
                "tabchar",
                "format-tables",
                "lists",
                "verbatims",
                "no-indent-envs",
                "wrap-chars",
            ],
        );
        fmt
    }

    fn lint(&mut self, table: &DeTable<'_>) -> LintConfig {
        let rules = lookup(table, "rules").and_then(|value| {
            let Some(rules) = value.as_table() else {
                self.invalid_type(&["lint", "rules"], "Object", value);
                return None;
            };
            Some(
                rules
                    .iter()
                    .filter_map(|(key, value)| {
                        let key = key.get_ref().as_ref();
                        // Valibot's record skips keys that can change a JS object's prototype.
                        if matches!(key, "__proto__" | "prototype" | "constructor") {
                            return None;
                        }
                        let path = ["lint", "rules", key];
                        if !rule_code(key) {
                            self.invalid(&path, "Rule codes are lowercase-kebab-case");
                        }
                        let value = value.get_ref();
                        let level = value.as_str().and_then(RuleLevel::parse);
                        if level.is_none() {
                            self.invalid_type(
                                &path,
                                r#"("off" | "error" | "warning" | "info" | "hint")"#,
                                value,
                            );
                        }
                        level.map(|level| (key.to_owned(), level))
                    })
                    .collect(),
            )
        });
        self.unknown(table, &["lint"], &["rules"]);
        LintConfig { rules }
    }

    fn table<'a>(&mut self, table: &'a DeTable<'a>, path: &[&str]) -> Option<&'a DeTable<'a>> {
        let value = lookup(table, path[path.len() - 1])?;
        value.as_table().or_else(|| {
            self.issue("unknown-key", path, "Unknown key");
            None
        })
    }

    fn boolean(&mut self, table: &DeTable<'_>, section: &str, key: &str) -> Option<bool> {
        let value = lookup(table, key)?;
        value.as_bool().or_else(|| {
            self.invalid_type(&[section, key], "boolean", value);
            None
        })
    }

    fn integer(&mut self, table: &DeTable<'_>, key: &str, max: u32) -> Option<u32> {
        let value = lookup(table, key)?;
        let path = ["fmt", key];
        let number = match value {
            DeValue::Integer(integer) => i128::from_str_radix(integer.as_str(), integer.radix())
                .ok()
                .map(|n| n as f64),
            DeValue::Float(float) => float.as_str().parse::<f64>().ok(),
            _ => None,
        };
        let Some(number) = number.filter(|number| !number.is_nan()) else {
            self.invalid_type(&path, "number", value);
            return None;
        };
        let received = number_label(number);
        if number.fract() != 0.0 {
            self.invalid(&path, &format!("Invalid integer: Received {received}"));
        }
        if number < 0.0 {
            self.invalid(
                &path,
                &format!("Invalid value: Expected >=0 but received {received}"),
            );
        }
        if number > f64::from(max) {
            self.invalid(
                &path,
                &format!("Invalid value: Expected <={max} but received {received}"),
            );
        }
        Some(number as u32)
    }

    fn string<'a>(&mut self, path: &[&str], value: Value<'a>) -> Option<&'a str> {
        value.as_str().or_else(|| {
            self.invalid_type(path, "string", value);
            None
        })
    }

    fn environments(&mut self, table: &DeTable<'_>, key: &str) -> Option<Vec<String>> {
        self.array(table, key, |reader, path, value| {
            let text = reader.string(path, value)?;
            if text.is_empty() {
                reader.invalid(path, "Invalid length: Expected >=1 but received 0");
            }
            Some(text.to_owned())
        })
    }

    fn array<T>(
        &mut self,
        table: &DeTable<'_>,
        key: &str,
        mut entry: impl FnMut(&mut Self, &[&str], Value<'_>) -> Option<T>,
    ) -> Option<Vec<T>> {
        let value = lookup(table, key)?;
        let Some(array) = value.as_array() else {
            self.invalid_type(&["fmt", key], "Array", value);
            return None;
        };
        Some(
            array
                .iter()
                .enumerate()
                .filter_map(|(i, value)| {
                    entry(self, &["fmt", key, &i.to_string()], value.get_ref())
                })
                .collect(),
        )
    }

    fn unknown(&mut self, table: &DeTable<'_>, path: &[&str], known: &[&str]) {
        if let Some((key, _)) = table
            .iter()
            .find(|(key, _)| !known.contains(&key.get_ref().as_ref()))
        {
            let mut path = path.to_vec();
            path.push(key.get_ref().as_ref());
            self.issue("unknown-key", &path, "Unknown key");
        }
    }

    fn invalid_type(&mut self, path: &[&str], expected: &str, value: Value<'_>) {
        let label = match value {
            DeValue::String(text) => format!("\"{text}\""),
            DeValue::Integer(n) => i128::from_str_radix(n.as_str(), n.radix())
                .map_or_else(|_| n.to_string(), |n| n.to_string()),
            DeValue::Float(n) => n
                .as_str()
                .parse::<f64>()
                .map_or_else(|_| n.to_string(), number_label),
            DeValue::Boolean(value) => value.to_string(),
            DeValue::Array(_) => "Array".into(),
            DeValue::Table(_) => "null".into(),
            DeValue::Datetime(_) => "TomlDate".into(),
        };
        self.invalid(
            path,
            &format!("Invalid type: Expected {expected} but received {label}"),
        );
    }

    fn invalid(&mut self, path: &[&str], message: &str) {
        self.issue("invalid-value", path, message);
    }

    fn issue(&mut self, code: &'static str, keys: &[&str], message: &str) {
        let location = locate_key(self.text, &self.index, keys);
        self.diagnostics.push(config_diagnostic(
            code,
            format!("{}: {message}", keys.join(".")),
            self.path,
            location,
        ));
    }
}

/// Whether a path names a file below the config's folder: no leading `/`, no
/// backslashes, and no empty, `.` or `..` parts.
pub fn is_relative_config_path(path: &str) -> bool {
    !path.contains('\\')
        && path
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}

fn rule_code(key: &str) -> bool {
    let mut bytes = key.bytes();
    bytes.next().is_some_and(|byte| byte.is_ascii_lowercase())
        && bytes.all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

fn number_label(number: f64) -> String {
    match number {
        f64::INFINITY => "Infinity".into(),
        f64::NEG_INFINITY => "-Infinity".into(),
        _ => number.to_string(),
    }
}

fn config_diagnostic(
    code: &'static str,
    message: String,
    path: &str,
    location: Location,
) -> Diagnostic {
    Diagnostic {
        source: "config",
        code,
        severity: RuleLevel::Error,
        message,
        path: Some(path.into()),
        location,
        fixes: Vec::new(),
    }
}

fn locate_key(text: &str, index: &LineIndex, keys: &[&str]) -> Location {
    let Some((key, parents)) = keys.split_last() else {
        return Location::line(1);
    };
    let header = |key: &str| {
        Regex::new(&format!(
            r"(?m)^[ \t]*(\[[ \t]*{}[ \t]*\])",
            regex::escape(key)
        ))
        .ok()
    };
    let start = if parents.is_empty() {
        0
    } else {
        header(&parents.join("."))
            .and_then(|pattern| pattern.find(text))
            .map_or(0, |found| found.end())
    };
    let key = regex::escape(key);
    let pattern = Regex::new(&format!(r#"(?m)^[ \t]*({key}|"{key}"|'{key}')[ \t]*="#)).ok();
    pattern
        .and_then(|pattern| {
            pattern
                .captures_at(text, start)
                .and_then(|captures| captures.get(1))
        })
        .or_else(|| {
            header(&keys.join("."))
                .and_then(|pattern| pattern.captures(text).and_then(|captures| captures.get(1)))
        })
        .map_or_else(
            || Location::line(1),
            |found| index.range(text.as_bytes(), Span::new(found.start(), found.end())),
        )
}

fn toml_error<'a>(text: &str, error: &'a toml::de::Error) -> (&'a str, usize) {
    let mut offset = error.span().map_or(0, |span| span.start).min(text.len());
    let message = error
        .message()
        .split(", expected ")
        .next()
        .unwrap_or_default();
    let message = match message {
        "string values must be quoted" => return bare_value_error(text, offset),
        "invalid value" | "expected value" | "invalid string" => "invalid value",
        "duplicate key" => "trying to redefine an already defined table or value",
        "unexpected content" | "expected newline, `#`" => {
            "each key-value declaration must be followed by an end-of-line"
        }
        "invalid key" | "invalid table header" | "unclosed table" | "key with no value"
            if offset == text.len() =>
        {
            let tail = text.rsplit(['\n', '[']).next().unwrap_or_default();
            offset -= tail.trim_start().len();
            "incomplete key-value: cannot find end of key"
        }
        "invalid key" | "invalid table header" | "unclosed table" | "key with no value" => {
            "illegal character in key"
        }
        "unquoted keys cannot be empty"
            if matches!(text.as_bytes().get(offset), Some(b'\n' | b'\r')) =>
        {
            "illegal character in key"
        }
        "unquoted keys cannot be empty" => "illegal empty bare key",
        "unexpected leading zero" => "illegal leading zero",
        "invalid float" | "invalid integer" => "illegal character in numeric literal",
        "invalid comment character" => "control characters are not allowed in comments",
        "invalid basic string" | "invalid literal string" if offset < text.len() => {
            "control characters are not allowed in strings"
        }
        "invalid basic string" | "invalid literal string" => {
            offset = text[..offset].rfind(['\'', '"']).unwrap_or(offset);
            "unfinished string"
        }
        "missing escaped value" => "unrecognised escape sequence",
        "extra assignment between key-value pairs" => {
            offset = offset.saturating_sub(1);
            "expected comma or end of structure"
        }
        "unclosed array" | "unclosed inline table" => {
            let array = message == "unclosed array";
            let previous = text.trim_end();
            if previous.ends_with(if array { ['[', ','] } else { ['{', ','] }) {
                if previous.len() < text.len() && array {
                    offset = text.len();
                    "invalid value"
                } else {
                    offset = previous
                        .rfind(if array { '[' } else { '{' })
                        .unwrap_or(offset);
                    if array {
                        "unfinished array"
                    } else {
                        "unfinished table"
                    }
                }
            } else {
                offset = text.len();
                "expected comma or end of structure"
            }
        }
        _ => error.message(),
    };
    (message, offset)
}

fn bare_value_error(text: &str, offset: usize) -> (&'static str, usize) {
    let fallback = ("invalid value", offset);
    let Some(tail) = text.get(offset..) else {
        return fallback;
    };
    let Some((first, rest)) = tail.split_once([' ', '\t']) else {
        return fallback;
    };
    let rest = rest.trim_start_matches([' ', '\t']);
    if rest.is_empty() || first.contains(['\n', '\r']) || rest.starts_with(['\n', '\r', '#']) {
        return fallback;
    }
    let Ok(value) = DeValue::parse(first) else {
        return fallback;
    };
    match value.get_ref() {
        DeValue::Boolean(_) | DeValue::Integer(_) | DeValue::Float(_) => {
            let message = if text[..offset]
                .trim_end_matches([' ', '\t'])
                .ends_with(['[', ','])
            {
                "expected comma or end of structure"
            } else {
                "each key-value declaration must be followed by an end-of-line"
            };
            (message, text.len() - rest.len())
        }
        _ => fallback,
    }
}

pub fn lint_config_diagnostics(text: &str, config: &Config, path: Option<&str>) -> Vec<Diagnostic> {
    let Some(rules) = config.lint.as_ref().and_then(|lint| lint.rules.as_ref()) else {
        return Vec::new();
    };
    let Ok(table) = DeTable::parse(text) else {
        return Vec::new();
    };
    let Some(rule_table) = lookup(table.get_ref(), "lint")
        .and_then(DeValue::as_table)
        .and_then(|lint| lookup(lint, "rules"))
        .and_then(DeValue::as_table)
    else {
        return Vec::new();
    };
    let index = LineIndex::new(text.as_bytes());
    rule_table
        .iter()
        .filter_map(|(key, _): (&Spanned<_>, _)| {
            let code = key.get_ref().as_ref();
            if !rules.contains_key(code) || crate::rules::Rule::from_code(code).is_some() {
                return None;
            }
            let key = regex::escape(code);
            let pattern = Regex::new(&format!(
                r#"(?m)(?:^|[{{,])[ \t]*("{key}"|'{key}'|{key})[ \t]*="#
            ))
            .unwrap();
            let location = pattern
                .captures(text)
                .and_then(|captures| captures.get(1))
                .map_or_else(
                    || Location::line(1),
                    |found| index.range(text.as_bytes(), Span::new(found.start(), found.end())),
                );
            let mut diagnostic = config_diagnostic(
                "unknown-rule",
                format!("lint.rules: No rule is named “{code}”"),
                path.unwrap_or(CONFIG_FILENAME),
                location,
            );
            diagnostic.severity = RuleLevel::Warning;
            Some(diagnostic)
        })
        .collect()
}
