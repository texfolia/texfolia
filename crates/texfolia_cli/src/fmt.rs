use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use rayon::prelude::*;
use tex_fmt::args::{Args, OptionArgs, TabChar as TexFmtTabChar};
use tex_fmt::format::format_file;
use tex_fmt::logging::Log;
use texfolia_core::config::{FmtConfig, TabChar};
use texfolia_core::diagnostics::{Diagnostic, Location, RuleLevel, format_diagnostic};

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

fn tex_fmt_args(cfg: &FmtConfig) -> Args {
    let mut opt = OptionArgs::default();
    if let Some(v) = cfg.wrap {
        opt.wrap = Some(v);
    }
    if let Some(v) = cfg.wraplen {
        opt.wraplen = Some(v as usize);
    }
    if let Some(v) = cfg.wrapmin {
        opt.wrapmin = Some(v as usize);
    }
    if let Some(v) = cfg.tabsize {
        opt.tabsize = Some(v);
    }
    if let Some(v) = cfg.tabchar {
        opt.tabchar = Some(match v {
            TabChar::Space => TexFmtTabChar::Space,
            TabChar::Tab => TexFmtTabChar::Tab,
        });
    }
    if let Some(v) = cfg.format_tables {
        opt.format_tables = Some(v);
    }
    if let Some(v) = &cfg.lists {
        opt.lists.extend(v.iter().cloned());
    }
    if let Some(v) = &cfg.verbatims {
        opt.verbatims.extend(v.iter().cloned());
    }
    if let Some(v) = &cfg.no_indent_envs {
        opt.no_indent_envs.extend(v.iter().cloned());
    }
    if let Some(v) = &cfg.wrap_chars
        && !v.is_empty()
    {
        opt.wrap_chars = v.clone();
    }
    let mut args = Args::from(opt);
    args.stdin = true;
    args
}

/// Formats `input` with upstream `tex-fmt` v0.5.7 using `cfg`.
/// Returns `(formatted_text, warnings)` where each warning is `(line, message)`.
pub fn format_latex(input: &str, cfg: &FmtConfig) -> (String, Vec<(usize, String)>) {
    // NAT-585: TEXFOLIA_FORMATTER=prototype in a build with the feature.
    #[cfg(feature = "format-prototype")]
    if texfolia_lsp::format::prototype_enabled() {
        let options = texfolia_lsp::format::prototype_options(cfg);
        return (texfolia_core::format::format(input, &options), Vec::new());
    }
    let mut args = tex_fmt_args(cfg);
    let mut logs = Vec::<Log>::new();
    args.resolve(&mut logs);
    let file = PathBuf::from("input");
    let output = format_file(input, &file, &args, &mut logs);
    let warnings = collect_warnings(&mut logs, &args);
    (output, warnings)
}

fn collect_warnings(logs: &mut Vec<Log>, args: &Args) -> Vec<(usize, String)> {
    // Match tex-fmt's preprocess_logs deduplication and chronological ordering,
    // without ANSI escape codes.
    logs.sort_by(|a, b| {
        (
            a.level,
            &a.file,
            a.linum_new,
            a.linum_old,
            &a.message,
            std::cmp::Reverse(a.time),
        )
            .cmp(&(
                b.level,
                &b.file,
                b.linum_new,
                b.linum_old,
                &b.message,
                std::cmp::Reverse(b.time),
            ))
    });
    logs.dedup_by(|a, b| {
        (
            a.level,
            &a.file,
            a.linum_new,
            a.linum_old,
            &a.line,
            &a.message,
        ) == (
            b.level,
            &b.file,
            b.linum_new,
            b.linum_old,
            &b.line,
            &b.message,
        )
    });
    logs.sort_by_key(|l| l.time);

    let mut out = Vec::new();
    for log in logs.iter() {
        if log.level <= args.verbosity {
            let linum_new = log
                .linum_new
                .map_or_else(String::new, |i| format!("Line {i} "));
            let linum_old = log
                .linum_old
                .map_or_else(String::new, |i| format!("({i}). "));
            let line_text = log.line.as_deref().map_or("", str::trim_start);
            let message = format!("{linum_new}{linum_old}{} {line_text}", log.message)
                .trim()
                .to_string();
            if !message.is_empty() {
                let line = log
                    .linum_new
                    .or_else(|| extract_line_number(&message))
                    .unwrap_or(1)
                    .max(1);
                out.push((line, message));
            }
        }
    }
    out
}

/// Parses tex-fmt's warning log lines into `fmt` diagnostics.
/// tex-fmt names the line in the message as `Line 3` or `line 3`.
pub fn fmt_diagnostics(logs: &str, path: Option<&str>) -> Vec<Diagnostic> {
    logs.split('\n')
        .filter_map(|raw| {
            let message = raw.trim();
            if message.is_empty() {
                return None;
            }
            let line = extract_line_number(message).unwrap_or(1).max(1);
            Some(Diagnostic {
                source: "fmt",
                code: "tex-fmt",
                severity: RuleLevel::Warning,
                message: message.to_string(),
                path: path.map(String::from),
                location: Location::line(line),
                fixes: Vec::new(),
            })
        })
        .collect()
}

fn warnings_to_diagnostics(warnings: &[(usize, String)], path: Option<&str>) -> Vec<Diagnostic> {
    warnings
        .iter()
        .map(|(line, message)| Diagnostic {
            source: "fmt",
            code: "tex-fmt",
            severity: RuleLevel::Warning,
            message: message.clone(),
            path: path.map(String::from),
            location: Location::line((*line).max(1)),
            fixes: Vec::new(),
        })
        .collect()
}

/// Finds `\bline (\d+)\b` (ASCII case-insensitive) in `message`.
fn extract_line_number(message: &str) -> Option<usize> {
    let bytes = message.as_bytes();
    let is_word = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
    let mut i = 0;
    while i + 5 <= bytes.len() {
        let word_start = i == 0 || !is_word(bytes[i - 1]);
        if word_start && bytes[i..i + 4].eq_ignore_ascii_case(b"line") && bytes[i + 4] == b' ' {
            let num_start = i + 5;
            let mut num_end = num_start;
            while num_end < bytes.len() && bytes[num_end].is_ascii_digit() {
                num_end += 1;
            }
            if num_end > num_start
                && (num_end == bytes.len() || !is_word(bytes[num_end]))
                && let Ok(n) = message[num_start..num_end].parse::<usize>()
            {
                return Some(n);
            }
        }
        i += 1;
    }
    None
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
            return if output == input {
                EXIT_OK
            } else {
                EXIT_CHANGES
            };
        }
        io.write_stdout(&output);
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

    let outcomes: Vec<FmtFileOutcome> = files
        .par_iter()
        .zip(configs.par_iter())
        .map(|(file, loaded)| {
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
            let changed = output != input;

            if changed && !check {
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
        })
        .collect();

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
