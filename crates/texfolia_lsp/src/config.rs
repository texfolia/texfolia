use std::collections::HashMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use texfolia_core::config::{CONFIG_FILENAME, Config, check_config};
use texfolia_core::diagnostics::{Diagnostic, Location, RuleLevel};

/// A resolved `texfolia.toml`, or the default configuration when none was found.
#[derive(Debug)]
pub struct LoadedConfig {
    pub path: Option<PathBuf>,
    pub config: Option<Config>,
    pub diagnostics: Vec<Diagnostic>,
}

impl LoadedConfig {
    fn default_none() -> Arc<Self> {
        Arc::new(Self {
            path: None,
            config: Some(Config::default()),
            diagnostics: Vec::new(),
        })
    }
}

/// Caches `texfolia.toml` lookups per directory and supports full invalidation
/// whenever any `texfolia.toml` changes on disk or in the editor.
pub struct ConfigStore {
    explicit_path: Option<PathBuf>,
    explicit_cache: Option<Arc<LoadedConfig>>,
    directories: HashMap<PathBuf, Arc<LoadedConfig>>,
    none: Arc<LoadedConfig>,
}

impl ConfigStore {
    pub fn new(explicit_path: Option<PathBuf>) -> Self {
        Self {
            explicit_path,
            explicit_cache: None,
            directories: HashMap::new(),
            none: LoadedConfig::default_none(),
        }
    }

    /// Drop all cached configs so subsequent lookups re-read from disk.
    pub fn invalidate(&mut self) {
        self.explicit_cache = None;
        self.directories.clear();
    }

    /// Resolve the config that applies to `file_path` (or the default config for
    /// unsaved / non-file documents when no explicit `--config` was provided).
    pub fn for_file(&mut self, file_path: Option<&Path>) -> Arc<LoadedConfig> {
        if let Some(explicit) = self.explicit_path.clone() {
            if let Some(cached) = &self.explicit_cache {
                return Arc::clone(cached);
            }
            let loaded = self.load_file(&explicit);
            self.explicit_cache = Some(Arc::clone(&loaded));
            return loaded;
        }

        let Some(dir) = file_path.and_then(Path::parent) else {
            return Arc::clone(&self.none);
        };
        if dir.as_os_str().is_empty() {
            return Arc::clone(&self.none);
        }
        self.find_in_directory(dir)
    }

    /// Parse a `texfolia.toml` from disk at `path` directly (used for publishing
    /// config diagnostics when a `texfolia.toml` is opened, edited, or saved).
    pub fn load_file(&self, path: &Path) -> Arc<LoadedConfig> {
        let shown = path.to_string_lossy();
        match fs::read_to_string(path) {
            Ok(text) => Self::parse_text(path.to_path_buf(), &text),
            Err(err) if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
                Arc::new(LoadedConfig {
                    path: Some(path.to_path_buf()),
                    config: None,
                    diagnostics: vec![Diagnostic {
                        source: "config",
                        code: "not-found",
                        severity: RuleLevel::Error,
                        message: "Config file not found".into(),
                        path: Some(shown.into_owned()),
                        location: Location::line(1),
                        fixes: Vec::new(),
                    }],
                })
            }
            Err(err) => Arc::new(LoadedConfig {
                path: Some(path.to_path_buf()),
                config: None,
                diagnostics: vec![Diagnostic {
                    source: "config",
                    code: "io-error",
                    severity: RuleLevel::Error,
                    message: err.to_string(),
                    path: Some(shown.into_owned()),
                    location: Location::line(1),
                    fixes: Vec::new(),
                }],
            }),
        }
    }

    /// Parse in-memory `texfolia.toml` contents (for live diagnostics while
    /// editing `texfolia.toml` before saving).
    pub fn parse_text(path: PathBuf, text: &str) -> Arc<LoadedConfig> {
        let shown = path.to_string_lossy();
        let parsed = check_config(text, Some(&shown));
        Arc::new(LoadedConfig {
            path: Some(path),
            config: parsed.config,
            diagnostics: parsed.diagnostics,
        })
    }

    fn find_in_directory(&mut self, directory: &Path) -> Arc<LoadedConfig> {
        if let Some(found) = self.directories.get(directory) {
            return Arc::clone(found);
        }

        let candidate = directory.join(CONFIG_FILENAME);
        let result = match fs::read_to_string(&candidate) {
            Ok(text) => Self::parse_text(candidate, &text),
            Err(err) if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
                match directory.parent() {
                    Some(parent) if parent != directory => self.find_in_directory(parent),
                    _ => Arc::clone(&self.none),
                }
            }
            Err(err) => Arc::new(LoadedConfig {
                path: Some(candidate.clone()),
                config: None,
                diagnostics: vec![Diagnostic {
                    source: "config",
                    code: "io-error",
                    severity: RuleLevel::Error,
                    message: err.to_string(),
                    path: Some(candidate.to_string_lossy().into_owned()),
                    location: Location::line(1),
                    fixes: Vec::new(),
                }],
            }),
        };

        self.directories
            .insert(directory.to_path_buf(), Arc::clone(&result));
        result
    }
}
