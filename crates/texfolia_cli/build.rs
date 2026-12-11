//! Embeds the built-in project starters from `apps/web/src/lib/templates/starters`,
//! the same folders the web app reads, so `texfolia init` works offline and
//! never drifts from the new-project dialog.

use std::env;
use std::fs;
use std::path::{Path, PathBuf};

use toml::de::{DeTable, DeValue};

struct Starter {
    id: String,
    title: String,
    description: String,
    order: i64,
    files: Vec<(String, PathBuf)>,
}

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let starters_dir = manifest_dir.join("../../apps/web/src/lib/templates/starters");
    let starters_dir = starters_dir
        .canonicalize()
        .unwrap_or_else(|err| panic!("can't read {}: {err}", starters_dir.display()));
    println!("cargo::rerun-if-changed={}", starters_dir.display());

    let mut starters = Vec::new();
    let mut entries: Vec<_> = fs::read_dir(&starters_dir)
        .expect("read starters")
        .map(|entry| entry.expect("read starters entry"))
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .collect();
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let id = entry.file_name().to_string_lossy().into_owned();
        let root = entry.path();
        let manifest = fs::read_to_string(root.join("starter.toml"))
            .unwrap_or_else(|err| panic!("starters/{id}/starter.toml: {err}"));
        let (title, description, order) = read_manifest(&id, &manifest);
        let mut files = Vec::new();
        collect_files(&root.join("files"), &root.join("files"), &mut files);
        files.sort();
        assert!(!files.is_empty(), "starters/{id}/files is empty");
        starters.push(Starter {
            id,
            title,
            description,
            order,
            files,
        });
    }
    starters.sort_by(|a, b| a.order.cmp(&b.order).then_with(|| a.id.cmp(&b.id)));

    let mut out = String::from("pub static STARTERS: &[Starter] = &[\n");
    for starter in &starters {
        out.push_str(&format!(
            "    Starter {{\n        id: {:?},\n        title: {:?},\n        description: {:?},\n        files: &[\n",
            starter.id, starter.title, starter.description
        ));
        for (path, source) in &starter.files {
            out.push_str(&format!(
                "            StarterFile {{ path: {path:?}, contents: include_bytes!({:?}) }},\n",
                source.to_string_lossy()
            ));
        }
        out.push_str("        ],\n    },\n");
    }
    out.push_str("];\n");

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
    fs::write(out_dir.join("starters.rs"), out).expect("write starters.rs");
}

fn read_manifest(id: &str, text: &str) -> (String, String, i64) {
    let table = DeTable::parse(text)
        .unwrap_or_else(|err| panic!("starters/{id}/starter.toml: {err}"))
        .into_inner();
    let string = |key: &str| match table.get(key).map(|value| value.get_ref()) {
        Some(DeValue::String(value)) => value.to_string(),
        _ => panic!("starters/{id}/starter.toml needs a string {key}"),
    };
    let order = match table.get("order").map(|value| value.get_ref()) {
        Some(DeValue::Integer(value)) => i64::from_str_radix(value.as_str(), value.radix()).ok(),
        _ => None,
    }
    .unwrap_or_else(|| panic!("starters/{id}/starter.toml needs a whole-number order"));
    (string("title"), string("description"), order)
}

/// Lists every file under `dir` as a `/`-separated path relative to `base`.
fn collect_files(base: &Path, dir: &Path, files: &mut Vec<(String, PathBuf)>) {
    for entry in fs::read_dir(dir).unwrap_or_else(|err| panic!("{}: {err}", dir.display())) {
        let entry = entry.expect("read starter entry");
        let path = entry.path();
        if entry.file_type().expect("file type").is_dir() {
            collect_files(base, &path, files);
        } else {
            let relative = path.strip_prefix(base).expect("relative starter path");
            let relative = relative
                .components()
                .map(|part| part.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            files.push((relative, path));
        }
    }
}
