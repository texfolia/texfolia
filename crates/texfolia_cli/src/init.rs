//! `texfolia init`: writes a minimal LaTeX project into a folder on disk.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::fmt::{EXIT_ERROR, EXIT_OK};
use crate::io::{CliIO, relative_display, resolve_path};

/// The files every new project starts with. Writing any of them over an
/// existing file is refused.
pub const PROJECT_FILES: &[(&str, &str)] =
    &[("main.tex", MAIN_TEX), ("texfolia.toml", TEXFOLIA_TOML)];

const MAIN_TEX: &str = "\
\\documentclass{article}

\\title{Untitled}
\\author{}
\\date{\\today}

\\begin{document}

\\maketitle

\\end{document}
";

const TEXFOLIA_TOML: &str = "\
[compile]
main = \"main.tex\"
engine = \"pdflatex\"
";

const VSCODE_EXTENSIONS: &str = "{\n  \"recommendations\": [\"texfolia.texfolia-vscode\"]\n}\n";

/// LaTeX's build output plus the main document's PDF. Other PDFs may be
/// figures, so they stay tracked.
const GITIGNORE: &str = "\
# LaTeX build output
*.aux
*.bbl
*.bcf
*.blg
*.dvi
*.fdb_latexmk
*.fls
*.lof
*.log
*.lot
*.nav
*.out
*.run.xml
*.snm
*.synctex.gz
*.toc
*.vrb
*.xdv
/main.pdf
";

/// Creates a project in `dir` (the current directory when `None`) and returns
/// the exit code. Writes nothing if `main.tex` or `texfolia.toml` already
/// exists there.
pub fn run_init(io: &mut CliIO<'_>, dir: Option<&str>) -> i32 {
    let here = resolve_path(&io.cwd, Path::new("."));
    let dest = resolve_path(&io.cwd, Path::new(dir.unwrap_or(".")));
    if fs::metadata(&dest).is_ok_and(|meta| !meta.is_dir()) {
        io.write_stderr(&format!(
            "texfolia init: {} exists and isn't a folder\n",
            relative_display(&io.cwd, &dest)
        ));
        return EXIT_ERROR;
    }

    let conflicts: Vec<&str> = PROJECT_FILES
        .iter()
        .map(|(path, _)| *path)
        .filter(|path| fs::symlink_metadata(dest.join(path)).is_ok())
        .collect();
    if !conflicts.is_empty() {
        let mut message = format!(
            "texfolia init: {} already has a project, so nothing was written:\n",
            display_dir(&here, &dest)
        );
        for conflict in conflicts {
            message.push_str(&format!("  {conflict}\n"));
        }
        message.push_str("Choose an empty or new folder: texfolia init <folder>\n");
        io.write_stderr(&message);
        return EXIT_ERROR;
    }

    let mut writes: Vec<(&str, &str)> = PROJECT_FILES.to_vec();
    // The extras never block a project: an existing .gitignore or VS Code
    // setup is the user's, so it's kept and the extra is skipped.
    for (path, contents) in [
        (".gitignore", GITIGNORE),
        (".vscode/extensions.json", VSCODE_EXTENSIONS),
    ] {
        if !blocked(&dest, path) {
            writes.push((path, contents));
        }
    }

    for (path, contents) in &writes {
        if let Err(err) = write_new(&dest.join(path), contents.as_bytes()) {
            io.write_stderr(&format!("texfolia init: couldn't write {path}: {err}\n"));
            return EXIT_ERROR;
        }
    }

    let mut message = format!("Created a project in {}:\n", display_dir(&here, &dest));
    for (path, _) in &writes {
        message.push_str(&format!("  {path}\n"));
    }
    let open = if dest == here {
        ".".to_string()
    } else {
        shell_quote(&relative_display(&here, &dest))
    };
    message.push_str(&format!(
        "\nOpen the folder in your editor, such as VS Code: code {open}\n"
    ));
    io.write_stdout(&message);
    EXIT_OK
}

/// Whether `relative` (a `/`-separated path under `dest`) or a parent of it
/// that isn't a folder is already taken on disk.
fn blocked(dest: &Path, relative: &str) -> bool {
    let parts: Vec<&str> = relative.split('/').collect();
    let mut path = dest.to_path_buf();
    for (index, part) in parts.iter().enumerate() {
        path.push(part);
        match fs::symlink_metadata(&path) {
            Err(_) => return false,
            Ok(_) if index + 1 == parts.len() => return true,
            Ok(meta) if !meta.is_dir() => return true,
            Ok(_) => {}
        }
    }
    false
}

/// Writes a file that mustn't exist yet, creating its folders.
fn write_new(path: &PathBuf, contents: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?
        .write_all(contents)
}

fn display_dir(cwd: &Path, dest: &Path) -> String {
    if dest == cwd {
        "the current folder".to_string()
    } else {
        relative_display(cwd, dest)
    }
}

/// Quotes a path for the suggested `code` command when it has spaces or quotes.
fn shell_quote(path: &str) -> String {
    if path
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "/._-~".contains(c))
    {
        path.to_string()
    } else {
        format!("\"{}\"", path.replace('"', "\\\""))
    }
}
