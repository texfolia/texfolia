//! Shared helpers: the same `[fmt]` settings for tex-fmt and Texfolia.

use std::path::PathBuf;

use tex_fmt::args::{Args, OptionArgs, TabChar as TexFmtTabChar};
use tex_fmt::format::format_file;
use tex_fmt::logging::Log;
use texfolia_core::config::{FmtConfig, TabChar};

/// tex-fmt's arguments for `config`, as `texfolia fmt` built them before
/// NAT-598.
pub fn tex_fmt_args(config: &FmtConfig) -> Args {
    let mut options = OptionArgs::default();
    // OptionArgs::default() holds tex-fmt's defaults; override what is set.
    options.wrap = config.wrap.or(options.wrap);
    options.wraplen = config.wraplen.map(|v| v as usize).or(options.wraplen);
    options.wrapmin = config.wrapmin.map(|v| v as usize).or(options.wrapmin);
    options.tabsize = config.tabsize.or(options.tabsize);
    if let Some(tab) = config.tabchar {
        options.tabchar = Some(match tab {
            TabChar::Space => TexFmtTabChar::Space,
            TabChar::Tab => TexFmtTabChar::Tab,
        });
    }
    options.format_tables = config.format_tables.or(options.format_tables);
    for (list, extra) in [
        (&mut options.lists, &config.lists),
        (&mut options.verbatims, &config.verbatims),
        (&mut options.no_indent_envs, &config.no_indent_envs),
    ] {
        if let Some(extra) = extra {
            list.extend(extra.iter().cloned());
        }
    }
    if let Some(chars) = &config.wrap_chars
        && !chars.is_empty()
    {
        options.wrap_chars = chars.clone();
    }
    let mut args = Args::from(options);
    args.stdin = true;
    let mut logs = Vec::new();
    args.resolve(&mut logs);
    args
}

/// Format with tex-fmt, as `texfolia fmt` did before NAT-598.
pub fn tex_fmt(text: &str, args: &Args) -> String {
    let mut logs = Vec::<Log>::new();
    format_file(text, &PathBuf::from("input"), args, &mut logs)
}

/// `[fmt]` settings from `key=value` arguments (TOML values), such as
/// `wrap=false` or `lists=["myitemize"]`.
pub fn config_from(pairs: &[String]) -> FmtConfig {
    let toml: String = pairs
        .iter()
        .map(|pair| {
            let (key, value) = pair.split_once('=').expect("key=value");
            format!("{key} = {value}\n")
        })
        .collect();
    let source = format!("[fmt]\n{toml}");
    let parsed = texfolia_core::config::parse_config(&source, None);
    let config = parsed.config.unwrap_or_else(|| panic!("invalid settings: {:?}", parsed.diagnostics));
    config.fmt.unwrap_or_default()
}

pub fn percentile(sorted: &[f64], p: f64) -> f64 {
    let index = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[index]
}
