use std::fs;
use std::path::Path;
use std::sync::Arc;

use texfolia_core::config::FmtConfig;
use texfolia_core::diagnostics::{Diagnostic, Location, RuleLevel, format_diagnostic};
use texfolia_core::format::{FormatOptions, format_edits};

use crate::cache::{FileCache, FileStamp, FmtCacheEntry};
use crate::config::{ConfigFinder, LoadedConfig, report_invalid_configs};
use crate::files::collect_files;
use crate::io::{CliIO, relative_display};

/// The files `texfolia fmt` formats when it searches a directory.
pub const FMT_EXTENSIONS: &[&str] = &[".tex", ".bib", ".sty", ".cls"];

/// Exit codes: formatted, `--check` found changes, or something failed.
pub const EXIT_OK: i32 = 0;
pub const EXIT_CHANGES: i32 = 1;
pub const EXIT_ERROR: i32 = 2;

#[derive(Clone, Debug, Default)]
pub struct FmtOptions {
    pub check: bool,
    pub stdin: bool,
    pub config: Option<String>,
    pub quiet: bool,
    pub no_cache: bool,
}

/// Formats `input` using `cfg`. Returns the formatted text, or `None` when
/// `input` is already formatted, and the formatter's warnings as
/// `(line, message)`.
pub fn format_latex(input: &str, cfg: &FmtConfig) -> (Option<String>, Vec<(usize, String)>) {
    let formatted = format_edits(input, &FormatOptions::from_config(cfg));
    let warnings = formatted
        .warnings
        .iter()
        .map(|warning| (warning.line, warning.message.to_string()))
        .collect();
    let output = (!formatted.edits.is_empty()).then(|| formatted.apply(input));
    (output, warnings)
}

fn warnings_to_diagnostics(warnings: &[(usize, String)], path: Option<&str>) -> Vec<Diagnostic> {
    warnings
        .iter()
        .map(|(line, message)| Diagnostic {
            source: "fmt",
            code: "fmt",
            severity: RuleLevel::Warning,
            message: message.clone(),
            path: path.map(String::from),
            location: Location::line((*line).max(1)),
            fixes: Vec::new(),
        })
        .collect()
}

enum FmtFileOutcome {
    Ok {
        shown: String,
        changed: bool,
        warnings: Vec<(usize, String)>,
        cache_update: Option<(String, FmtCacheEntry)>,
    },
    Err {
        shown: String,
        error: String,
    },
}

/// Runs `texfolia fmt` and returns its exit code.
pub fn run_fmt(io: &mut CliIO<'_>, paths: &[String], options: &FmtOptions) -> i32 {
    let mut finder = ConfigFinder::new(io.cwd.clone());
    let explicit: Option<Arc<LoadedConfig>> = options.config.as_deref().map(|p| finder.load(p));

    if options.stdin {
        if !paths.is_empty() {
            io.write_stderr("texfolia fmt: --stdin doesn't take paths.\n");
            return EXIT_ERROR;
        }
        let loaded = explicit
            .clone()
            .unwrap_or_else(|| finder.find(&io.cwd.clone()));
        if report_invalid_configs(io, std::slice::from_ref(&loaded)) {
            return EXIT_ERROR;
        }
        let input = match io.read_stdin() {
            Ok(text) => text,
            Err(err) => {
                io.write_stderr(&format!("<stdin>: {err}\n"));
                return EXIT_ERROR;
            }
        };
        let fmt_cfg = loaded
            .config
            .as_ref()
            .and_then(|c| c.fmt.as_ref())
            .cloned()
            .unwrap_or_default();
        let (output, warnings) = format_latex(&input, &fmt_cfg);
        if !options.quiet {
            for diag in warnings_to_diagnostics(&warnings, None) {
                io.write_stderr(&format!("{}\n", format_diagnostic(&diag)));
            }
        }
        if options.check {
            return if output.is_none() {
                EXIT_OK
            } else {
                EXIT_CHANGES
            };
        }
        io.write_stdout(output.as_deref().unwrap_or(&input));
        return EXIT_OK;
    }

    let search_paths: Vec<String> = if paths.is_empty() {
        vec![".".to_string()]
    } else {
        paths.to_vec()
    };

    let mut errors = Vec::new();
    let files = collect_files(&io.cwd, &search_paths, FMT_EXTENSIONS, &mut errors);
    for err in &errors {
        io.write_stderr(&format!("{err}\n"));
    }

    let configs: Vec<Arc<LoadedConfig>> = files
        .iter()
        .map(|file| {
            if let Some(exp) = &explicit {
                Arc::clone(exp)
            } else {
                let dir = file.parent().unwrap_or_else(|| Path::new("."));
                finder.find(dir)
            }
        })
        .collect();
    if report_invalid_configs(io, &configs) {
        return EXIT_ERROR;
    }

    let mut cache = FileCache::load(&io.cwd, !options.no_cache);
    let cwd = &io.cwd;
    let check = options.check;

    let pairs: Vec<_> = files.iter().zip(&configs).collect();
    let outcomes: Vec<FmtFileOutcome> = crate::parallel::map(&pairs, |&(file, loaded)| {
        let shown = relative_display(cwd, file);
        let key = file.to_string_lossy().into_owned();
        let config_hash = loaded.fmt_hash;
        let stamp = FileStamp::from_path(file);

        // Fast path: 1 stat hit when file hasn't changed and config matches.
        if let (Some(stamp), Some(entry)) = (stamp, cache.get_fmt(&key))
            && entry.stamp == stamp
            && entry.config_hash == config_hash
            && (check || !entry.changed)
        {
            return FmtFileOutcome::Ok {
                shown,
                changed: entry.changed,
                warnings: entry.warnings.clone(),
                cache_update: None,
            };
        }

        let input = match fs::read_to_string(file) {
            Ok(text) => text,
            Err(err) => {
                return FmtFileOutcome::Err {
                    shown,
                    error: err.to_string(),
                };
            }
        };
        let content_hash = *blake3::hash(input.as_bytes()).as_bytes();

        // Second-level cache hit: mtime changed but content + config are identical.
        if let Some(entry) = cache.get_fmt(&key)
            && entry.content_hash == content_hash
            && entry.config_hash == config_hash
            && (check || !entry.changed)
        {
            let update = stamp.map(|s| {
                (
                    key,
                    FmtCacheEntry {
                        stamp: s,
                        content_hash,
                        config_hash,
                        changed: entry.changed,
                        warnings: entry.warnings.clone(),
                    },
                )
            });
            return FmtFileOutcome::Ok {
                shown,
                changed: entry.changed,
                warnings: entry.warnings.clone(),
                cache_update: update,
            };
        }

        let fmt_cfg = loaded
            .config
            .as_ref()
            .and_then(|c| c.fmt.as_ref())
            .cloned()
            .unwrap_or_default();
        let (output, warnings) = format_latex(&input, &fmt_cfg);
        let changed = output.is_some();

        if let Some(output) = output.filter(|_| !check) {
            if let Err(err) = fs::write(file, &output) {
                return FmtFileOutcome::Err {
                    shown,
                    error: err.to_string(),
                };
            }
            let new_stamp = FileStamp::from_path(file);
            let new_hash = *blake3::hash(output.as_bytes()).as_bytes();
            let update = new_stamp.map(|s| {
                (
                    key,
                    FmtCacheEntry {
                        stamp: s,
                        content_hash: new_hash,
                        config_hash,
                        changed: false,
                        warnings: warnings.clone(),
                    },
                )
            });
            return FmtFileOutcome::Ok {
                shown,
                changed: true,
                warnings,
                cache_update: update,
            };
        }

        let update = stamp.map(|s| {
            (
                key,
                FmtCacheEntry {
                    stamp: s,
                    content_hash,
                    config_hash,
                    changed,
                    warnings: warnings.clone(),
                },
            )
        });

        FmtFileOutcome::Ok {
            shown,
            changed,
            warnings,
            cache_update: update,
        }
    });

    let mut changed = 0usize;
    let mut failed = errors.len();

    for outcome in outcomes {
        match outcome {
            FmtFileOutcome::Ok {
                shown,
                changed: file_changed,
                warnings,
                cache_update,
            } => {
                if !options.quiet {
                    for diag in warnings_to_diagnostics(&warnings, Some(&shown)) {
                        io.write_stderr(&format!("{}\n", format_diagnostic(&diag)));
                    }
                }
                if file_changed {
                    changed += 1;
                    if check {
                        io.write_stdout(&format!("Would reformat: {shown}\n"));
                    }
                }
                if let Some((key, entry)) = cache_update {
                    cache.put_fmt(key, entry);
                }
            }
            FmtFileOutcome::Err { shown, error } => {
                failed += 1;
                io.write_stderr(&format!("{shown}: {error}\n"));
            }
        }
    }

    cache.save();

    let unchanged = files
        .len()
        .saturating_sub(changed)
        .saturating_sub(failed.saturating_sub(errors.len()));
    let count = |n: usize| format!("{n} file{}", if n == 1 { "" } else { "s" });
    let mut summary = vec![
        format!(
            "{} {}",
            count(changed),
            if check {
                "would be reformatted"
            } else {
                "reformatted"
            }
        ),
        format!(
            "{} {}",
            count(unchanged),
            if check {
                "already formatted"
            } else {
                "left unchanged"
            }
        ),
    ];
    if failed > 0 {
        summary.push(format!("{} failed", count(failed)));
    }
    io.write_stdout(&format!("{}\n", summary.join(", ")));

    if failed > 0 {
        EXIT_ERROR
    } else if check && changed > 0 {
        EXIT_CHANGES
    } else {
        EXIT_OK
    }
}
