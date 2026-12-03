use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use ignore::WalkBuilder;

use crate::io::resolve_path;

/// Every file under `paths` whose extension is listed, in a stable sorted order.
/// Directories are searched with `.gitignore` support, skipping hidden files and
/// `node_modules`; a file named directly is kept whatever its extension.
/// Paths that can't be read are added to `errors`.
pub fn collect_files(
    cwd: &Path,
    paths: &[String],
    extensions: &[&str],
    errors: &mut Vec<String>,
) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut files = Vec::new();

    for raw in paths {
        let absolute = resolve_path(cwd, Path::new(raw));
        let meta = match fs::metadata(&absolute) {
            Ok(meta) => meta,
            Err(err) => {
                if matches!(err.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) {
                    errors.push(format!("{raw}: No such file or directory"));
                } else {
                    errors.push(format!("{raw}: {err}"));
                }
                continue;
            }
        };

        if meta.is_dir() {
            let mut dir_files = Vec::new();
            let mut builder = WalkBuilder::new(&absolute);
            builder
                .hidden(true)
                .git_ignore(true)
                .git_global(true)
                .git_exclude(true)
                .require_git(false)
                .parents(true)
                .filter_entry(|entry| {
                    // Always skip node_modules even when there is no .gitignore.
                    if entry.depth() > 0 && entry.file_name() == "node_modules" {
                        return false;
                    }
                    true
                });

            for result in builder.build() {
                let entry = match result {
                    Ok(entry) => entry,
                    Err(_) => continue,
                };
                if entry.depth() == 0 {
                    continue;
                }
                if !entry.file_type().is_some_and(|ft| ft.is_file()) {
                    continue;
                }
                let path = entry.into_path();
                if has_extension(&path, extensions) {
                    dir_files.push(path);
                }
            }
            dir_files.sort();
            for path in dir_files {
                if seen.insert(path.clone()) {
                    files.push(path);
                }
            }
        } else if seen.insert(absolute.clone()) {
            files.push(absolute);
        }
    }

    files
}

fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    extensions.iter().any(|ext| name.ends_with(ext))
}
