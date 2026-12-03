use std::path::{Path, PathBuf};

use tex_fmt::args::{Args, OptionArgs, TabChar as TexFmtTabChar};
use tex_fmt::format::format_file;
use tex_fmt::logging::Log;
use texfolia_core::config::{CONFIG_FILENAME, FmtConfig, TabChar};

/// Format LaTeX / BibTeX / `.sty` / `.cls` source with upstream `tex-fmt` v0.5.7
/// using `cfg` (matching `texfolia fmt`).
pub fn format_latex(input: &str, cfg: &FmtConfig) -> String {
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
    let mut logs = Vec::<Log>::new();
    args.resolve(&mut logs);
    let file = PathBuf::from("input");
    format_file(input, &file, &args, &mut logs)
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

/// Returns true if a file can be formatted by `tex-fmt` (`.tex`, `.ltx`, `.bib`,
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
