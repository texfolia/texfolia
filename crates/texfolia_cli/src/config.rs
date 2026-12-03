use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use texfolia_core::config::{CONFIG_FILENAME, Config, parse_config};
use texfolia_core::diagnostics::{Diagnostic, Location, RuleLevel, format_diagnostic};

use crate::io::{CliIO, relative_display, resolve_path};

/// A `texfolia.toml` that was read, or none found.
#[derive(Debug)]
pub struct LoadedConfig {
    pub path: Option<PathBuf>,
    pub config: Option<Config>,
    pub diagnostics: Vec<Diagnostic>,
    pub text: Option<String>,
    pub fmt_hash: [u8; 32],
    pub lint_hash: [u8; 32],
}

impl LoadedConfig {
    fn none() -> Arc<Self> {
        let default_cfg = Config::default();
        Arc::new(Self {
            path: None,
            fmt_hash: hash_fmt(&default_cfg),
            lint_hash: hash_lint(&default_cfg),
            config: Some(default_cfg),
            diagnostics: Vec::new(),
            text: None,
        })
    }
}

fn hash_fmt(config: &Config) -> [u8; 32] {
    let json = serde_json::to_vec(&config.fmt).unwrap_or_default();
    *blake3::hash(&json).as_bytes()
}

fn hash_lint(config: &Config) -> [u8; 32] {
    let json = serde_json::to_vec(&config.lint).unwrap_or_default();
    *blake3::hash(&json).as_bytes()
}

/// Finds the `texfolia.toml` that applies to files in a directory: the nearest
/// one in it or a parent. Each directory is looked up at most once.
pub struct ConfigFinder {
    cwd: PathBuf,
    directories: HashMap<PathBuf, Arc<LoadedConfig>>,
    none: Arc<LoadedConfig>,
}

impl ConfigFinder {
    pub fn new(cwd: PathBuf) -> Self {
        Self {
            cwd,
            directories: HashMap::new(),
            none: LoadedConfig::none(),
        }
    }

    /// Reads one config file, such as one named with `--config`.
    pub fn load(&self, path: &str) -> Arc<LoadedConfig> {
        let absolute = resolve_path(&self.cwd, Path::new(path));
        let text = match fs::read_to_string(&absolute) {
            Ok(text) => Some(text),
            Err(err) if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
                None
            }
            Err(err) => {
                let shown = relative_display(&self.cwd, &absolute);
                return Arc::new(LoadedConfig {
                    path: Some(absolute),
                    config: None,
                    diagnostics: vec![Diagnostic {
                        source: "config",
                        code: "io-error",
                        severity: RuleLevel::Error,
                        message: err.to_string(),
                        path: Some(shown),
                        location: Location::line(1),
                        fixes: Vec::new(),
                    }],
                    text: None,
                    fmt_hash: [0; 32],
                    lint_hash: [0; 32],
                });
            }
        };
        self.parse(absolute, text)
    }

    fn parse(&self, absolute: PathBuf, text: Option<String>) -> Arc<LoadedConfig> {
        let shown = relative_display(&self.cwd, &absolute);
        let Some(text) = text else {
            return Arc::new(LoadedConfig {
                path: Some(absolute),
                config: None,
                diagnostics: vec![Diagnostic {
                    source: "config",
                    code: "not-found",
                    severity: RuleLevel::Error,
                    message: "Config file not found".into(),
                    path: Some(shown),
                    location: Location::line(1),
                    fixes: Vec::new(),
                }],
                text: None,
                fmt_hash: [0; 32],
                lint_hash: [0; 32],
            });
        };
        let parsed = parse_config(&text, Some(&shown));
        match parsed.config {
            Some(config) => {
                let fmt_hash = hash_fmt(&config);
                let lint_hash = hash_lint(&config);
                Arc::new(LoadedConfig {
                    path: Some(absolute),
                    config: Some(config),
                    diagnostics: Vec::new(),
                    text: Some(text),
                    fmt_hash,
                    lint_hash,
                })
            }
            None => Arc::new(LoadedConfig {
                path: Some(absolute),
                config: None,
                diagnostics: parsed.diagnostics,
                text: Some(text),
                fmt_hash: [0; 32],
                lint_hash: [0; 32],
            }),
        }
    }

    /// The config for files in `directory`.
    pub fn find(&mut self, directory: &Path) -> Arc<LoadedConfig> {
        let absolute = resolve_path(&self.cwd, directory);
        if let Some(found) = self.directories.get(&absolute) {
            return Arc::clone(found);
        }

        let candidate = absolute.join(CONFIG_FILENAME);
        let result = match fs::read_to_string(&candidate) {
            Ok(text) => self.parse(candidate, Some(text)),
            Err(err) if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
                match absolute.parent() {
                    Some(parent) if parent != absolute => self.find(parent),
                    _ => Arc::clone(&self.none),
                }
            }
            Err(err) => {
                let shown = relative_display(&self.cwd, &candidate);
                Arc::new(LoadedConfig {
                    path: Some(candidate),
                    config: None,
                    diagnostics: vec![Diagnostic {
                        source: "config",
                        code: "io-error",
                        severity: RuleLevel::Error,
                        message: err.to_string(),
                        path: Some(shown),
                        location: Location::line(1),
                        fixes: Vec::new(),
                    }],
                    text: None,
                    fmt_hash: [0; 32],
                    lint_hash: [0; 32],
                })
            }
        };

        self.directories.insert(absolute, Arc::clone(&result));
        result
    }
}

/// Writes the problems of every invalid config to stderr, once per file, and
/// returns whether there were any.
pub fn report_invalid_configs(io: &mut CliIO<'_>, configs: &[Arc<LoadedConfig>]) -> bool {
    let mut seen: HashSet<&Path> = HashSet::new();
    let mut found = false;
    for loaded in configs {
        if loaded.config.is_some() {
            continue;
        }
        if let Some(path) = loaded.path.as_deref()
            && !seen.insert(path)
        {
            continue;
        }
        found = true;
        for diagnostic in &loaded.diagnostics {
            io.write_stderr(&format!("{}\n", format_diagnostic(diagnostic)));
        }
    }
    found
}
