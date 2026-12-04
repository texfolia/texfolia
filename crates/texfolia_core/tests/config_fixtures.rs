//! The texfolia.toml fixtures in packages/latex/test/config, which the JSON
//! Schema is also tested against. Each `.toml` has a `.json` beside it with
//! what `check_config` returns; `UPDATE_CONFIG_FIXTURES=1` rewrites them.
//! They're compared as JSON values, since `bun fmt` reflows the files.
#![cfg(feature = "config")]

use std::{fs, path::Path};

use texfolia_core::{RuleLevel, config::check_config};

fn fixtures(group: &str) -> Vec<std::path::PathBuf> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/latex/test/config")
        .join(group);
    let mut files: Vec<_> = fs::read_dir(&dir)
        .unwrap_or_else(|error| panic!("{}: {error}", dir.display()))
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "toml"))
        .collect();
    files.sort();
    assert!(!files.is_empty(), "no fixtures in {}", dir.display());
    files
}

fn check(group: &str, valid: bool) {
    let update = std::env::var_os("UPDATE_CONFIG_FIXTURES").is_some();
    let mut stale = Vec::new();
    for path in fixtures(group) {
        let text = fs::read_to_string(&path).unwrap();
        let result = check_config(&text, None);
        let errors = result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.severity == RuleLevel::Error)
            .count();
        if valid {
            assert!(
                result.config.is_some() && errors == 0,
                "{} should be valid: {:#?}",
                path.display(),
                result.diagnostics
            );
        } else {
            assert!(
                result.config.is_none() && errors > 0,
                "{} should be invalid",
                path.display()
            );
        }
        let actual = serde_json::to_value(&result).unwrap();
        let expected_path = path.with_extension("json");
        if update {
            let text = serde_json::to_string_pretty(&actual).unwrap() + "\n";
            fs::write(&expected_path, text).unwrap();
        } else if fs::read_to_string(&expected_path)
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
            != Some(actual.clone())
        {
            stale.push(format!("{}:\n{actual:#}", expected_path.display()));
        }
    }
    assert!(
        stale.is_empty(),
        "Results changed; rerun with UPDATE_CONFIG_FIXTURES=1 if that's intended.\n{}",
        stale.join("\n")
    );
}

#[test]
fn valid_configs_parse() {
    check("valid", true);
}

#[test]
fn invalid_configs_report_errors() {
    check("invalid", false);
}

/// Mistakes JSON Schema can't express, so only the parser reports them.
#[test]
fn rust_only_constraints_report_errors() {
    check("rust-only", false);
}
