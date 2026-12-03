use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use texfolia_core::diagnostics::{Diagnostic, Fix, Location, RuleLevel, TextEdit};

pub const TOOL_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Metadata stamp from a single `stat` syscall.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
pub struct FileStamp {
    pub mtime_secs: i64,
    pub mtime_nanos: u32,
    pub size: u64,
}

impl FileStamp {
    pub fn from_path(path: &Path) -> Option<Self> {
        let meta = fs::metadata(path).ok()?;
        let modified = meta.modified().ok()?;
        let (mtime_secs, mtime_nanos) = match modified.duration_since(UNIX_EPOCH) {
            Ok(d) => (d.as_secs() as i64, d.subsec_nanos()),
            Err(e) => {
                let d = e.duration();
                (-(d.as_secs() as i64), d.subsec_nanos())
            }
        };
        Some(Self {
            mtime_secs,
            mtime_nanos,
            size: meta.len(),
        })
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FmtCacheEntry {
    pub stamp: FileStamp,
    pub content_hash: [u8; 32],
    pub config_hash: [u8; 32],
    pub changed: bool,
    pub warnings: Vec<(usize, String)>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DepStamp {
    pub path: String,
    pub stamp: FileStamp,
    pub content_hash: [u8; 32],
    pub config_hash: [u8; 32],
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LintCacheEntry {
    pub stamp: FileStamp,
    pub content_hash: [u8; 32],
    pub config_hash: [u8; 32],
    pub deps: Vec<DepStamp>,
    pub diagnostics: Vec<CachedDiagnostic>,
}

/// Owned representation of `texfolia_core::Diagnostic` for cache serialization.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CachedDiagnostic {
    pub source: String,
    pub code: String,
    pub severity: RuleLevel,
    pub message: String,
    pub path: Option<String>,
    pub line: usize,
    pub column: Option<usize>,
    pub end_line: Option<usize>,
    pub end_column: Option<usize>,
    pub fixes: Vec<CachedFix>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CachedFix {
    pub title: String,
    pub edits: Vec<CachedTextEdit>,
    pub safe: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CachedTextEdit {
    pub line: usize,
    pub column: Option<usize>,
    pub end_line: Option<usize>,
    pub end_column: Option<usize>,
    pub text: String,
}

impl CachedDiagnostic {
    pub fn from_core(d: &Diagnostic) -> Self {
        Self {
            source: d.source.to_string(),
            code: d.code.to_string(),
            severity: d.severity,
            message: d.message.clone(),
            path: d.path.clone(),
            line: d.location.line,
            column: d.location.column,
            end_line: d.location.end_line,
            end_column: d.location.end_column,
            fixes: d
                .fixes
                .iter()
                .map(|f| CachedFix {
                    title: f.title.clone(),
                    edits: f
                        .edits
                        .iter()
                        .map(|e| CachedTextEdit {
                            line: e.location.line,
                            column: e.location.column,
                            end_line: e.location.end_line,
                            end_column: e.location.end_column,
                            text: e.text.clone(),
                        })
                        .collect(),
                    safe: f.safe,
                })
                .collect(),
        }
    }

    pub fn to_core(&self) -> Option<Diagnostic> {
        let source = intern_source(&self.source)?;
        let code = intern_code(&self.code)?;
        Some(Diagnostic {
            source,
            code,
            severity: self.severity,
            message: self.message.clone(),
            path: self.path.clone(),
            location: Location {
                line: self.line,
                column: self.column,
                end_line: self.end_line,
                end_column: self.end_column,
            },
            fixes: self
                .fixes
                .iter()
                .map(|f| Fix {
                    title: f.title.clone(),
                    edits: f
                        .edits
                        .iter()
                        .map(|e| TextEdit {
                            location: Location {
                                line: e.line,
                                column: e.column,
                                end_line: e.end_line,
                                end_column: e.end_column,
                            },
                            text: e.text.clone(),
                        })
                        .collect(),
                    safe: f.safe,
                })
                .collect(),
        })
    }
}

fn intern_source(s: &str) -> Option<&'static str> {
    match s {
        "syntax" => Some("syntax"),
        "lint" => Some("lint"),
        "fmt" => Some("fmt"),
        "config" => Some("config"),
        _ => None,
    }
}

fn intern_code(code: &str) -> Option<&'static str> {
    if let Some(rule) = texfolia_core::Rule::from_code(code) {
        return Some(rule.code());
    }
    match code {
        "unmatched-environment" => Some("unmatched-environment"),
        "unmatched-brace" => Some("unmatched-brace"),
        "unmatched-math" => Some("unmatched-math"),
        "unused-suppression" => Some("unused-suppression"),
        _ => None,
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct CacheData {
    version: String,
    fmt: BTreeMap<String, FmtCacheEntry>,
    lint: BTreeMap<String, LintCacheEntry>,
}

impl Default for CacheData {
    fn default() -> Self {
        Self {
            version: TOOL_VERSION.to_string(),
            fmt: BTreeMap::new(),
            lint: BTreeMap::new(),
        }
    }
}

pub struct FileCache {
    path: Option<PathBuf>,
    data: CacheData,
    dirty: bool,
}

impl FileCache {
    pub fn disabled() -> Self {
        Self {
            path: None,
            data: CacheData::default(),
            dirty: false,
        }
    }

    pub fn load(cwd: &Path, enabled: bool) -> Self {
        if !enabled || env::var_os("TEXFOLIA_NO_CACHE").is_some_and(|v| v == "1") {
            return Self::disabled();
        }
        let Some(dir) = cache_dir() else {
            return Self::disabled();
        };
        let key = blake3::hash(cwd.to_string_lossy().as_bytes()).to_hex();
        let path = dir.join(format!("v1-{}.json", &key[..16]));
        let data = fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<CacheData>(&bytes).ok())
            .filter(|d| d.version == TOOL_VERSION)
            .unwrap_or_default();
        Self {
            path: Some(path),
            data,
            dirty: false,
        }
    }

    pub fn get_fmt(&self, key: &str) -> Option<&FmtCacheEntry> {
        self.data.fmt.get(key)
    }

    pub fn put_fmt(&mut self, key: String, entry: FmtCacheEntry) {
        if self.path.is_some() {
            self.data.fmt.insert(key, entry);
            self.dirty = true;
        }
    }

    pub fn get_lint(&self, key: &str) -> Option<&LintCacheEntry> {
        self.data.lint.get(key)
    }

    pub fn put_lint(&mut self, key: String, entry: LintCacheEntry) {
        if self.path.is_some() {
            self.data.lint.insert(key, entry);
            self.dirty = true;
        }
    }

    pub fn save(&self) {
        if !self.dirty {
            return;
        }
        let Some(path) = &self.path else {
            return;
        };
        let Some(parent) = path.parent() else {
            return;
        };
        if fs::create_dir_all(parent).is_err() {
            return;
        }
        let Ok(bytes) = serde_json::to_vec(&self.data) else {
            return;
        };
        let tmp = path.with_extension(format!("tmp.{}", std::process::id()));
        if fs::write(&tmp, bytes).is_ok() {
            let _ = fs::rename(&tmp, path);
        }
    }
}

fn cache_dir() -> Option<PathBuf> {
    if let Some(dir) = env::var_os("TEXFOLIA_CACHE_DIR") {
        return Some(PathBuf::from(dir));
    }
    if let Some(xdg) = env::var_os("XDG_CACHE_HOME") {
        return Some(PathBuf::from(xdg).join("texfolia"));
    }
    #[cfg(target_os = "macos")]
    if let Some(home) = env::var_os("HOME") {
        return Some(PathBuf::from(home).join("Library/Caches/texfolia"));
    }
    #[cfg(target_os = "windows")]
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        return Some(PathBuf::from(local).join("texfolia").join("cache"));
    }
    env::var_os("HOME").map(|home| PathBuf::from(home).join(".cache").join("texfolia"))
}
