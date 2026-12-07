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

/// NAT-585: whether `TEXFOLIA_FORMATTER=prototype` selects the prototype
/// formatter in `texfolia_core::format`. Always false in release builds.
pub fn prototype_enabled() -> bool {
    #[cfg(feature = "format-prototype")]
    {
        static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *ENABLED.get_or_init(|| {
            std::env::var("TEXFOLIA_FORMATTER").is_ok_and(|value| value == "prototype")
        })
    }
    #[cfg(not(feature = "format-prototype"))]
    {
        false
    }
}

/// An open document. The prototype formatter reads the parser's events, so
/// it keeps them; lint alone doesn't need them.
pub fn new_document(units: Vec<u16>) -> texfolia_core::Document<u16> {
    if prototype_enabled() {
        texfolia_core::Document::new(units)
    } else {
        texfolia_core::Document::for_lint(units)
    }
}

/// The prototype's settings from `[fmt]`. It doesn't wrap or align tables,
/// so `wrap`, `wraplen`, `wrapmin`, `wrap-chars` and `format-tables` are
/// ignored.
#[cfg(feature = "format-prototype")]
pub fn prototype_options(cfg: &FmtConfig) -> texfolia_core::format::FormatOptions {
    let mut options = texfolia_core::format::FormatOptions::default();
    if let Some(tabsize) = cfg.tabsize {
        options.tabsize = tabsize;
    }
    options.tabs = cfg.tabchar == Some(TabChar::Tab);
    for (list, extra) in [
        (&mut options.lists, &cfg.lists),
        (&mut options.verbatims, &cfg.verbatims),
        (&mut options.no_indent_envs, &cfg.no_indent_envs),
    ] {
        if let Some(extra) = extra {
            list.extend(extra.iter().cloned());
        }
    }
    options
}

/// Format an open document with the prototype, reusing its parse, as
/// whitespace-only LSP edits.
#[cfg(feature = "format-prototype")]
pub fn prototype_text_edits(
    doc: &texfolia_core::Document<u16>,
    cfg: &FmtConfig,
) -> Option<Vec<lsp_types::TextEdit>> {
    let edits = doc.format_edits(&prototype_options(cfg)).ok()?;
    let position = |offset| {
        let (line, character) = doc.line_character(offset);
        lsp_types::Position { line, character }
    };
    Some(
        edits
            .into_iter()
            .map(|edit| lsp_types::TextEdit {
                range: lsp_types::Range {
                    start: position(edit.span.from),
                    end: position(edit.span.to),
                },
                new_text: edit.text,
            })
            .collect(),
    )
}
