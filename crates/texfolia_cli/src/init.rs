//! `texfolia init`: writes a built-in starter into a folder on disk.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use texfolia_core::config::parse_config;

use crate::fmt::{EXIT_ERROR, EXIT_OK};
use crate::io::{CliIO, relative_display, resolve_path};

/// One file a starter copies into a new project.
pub struct StarterFile {
    /// A relative path with `/` separators, such as `chapters/intro.tex`.
    pub path: &'static str,
    pub contents: &'static [u8],
}

/// A built-in project starter, embedded from `apps/web/src/lib/templates/starters/<id>/`.
pub struct Starter {
    pub id: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub files: &'static [StarterFile],
}

include!(concat!(env!("OUT_DIR"), "/starters.rs"));

/// Every built-in starter, in the order the web app's new-project dialog lists them.
pub fn starters() -> &'static [Starter] {
    STARTERS
}

pub fn find_starter(id: &str) -> Option<&'static Starter> {
    STARTERS.iter().find(|starter| starter.id == id)
}

#[derive(Debug, Default)]
pub struct InitOptions {
    /// The starter's id. Without one, `run_init` asks on a terminal.
    pub template: Option<String>,
    /// Print the starters instead of creating a project.
    pub list: bool,
}

const VSCODE_EXTENSIONS: &str = "{\n  \"recommendations\": [\"texfolia.texfolia-vscode\"]\n}\n";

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
";

/// Creates a project from a starter in `dir` (the current directory when
/// `None`) and returns the exit code. Writes nothing if any of the starter's
/// files already exists there.
pub fn run_init(io: &mut CliIO<'_>, dir: Option<&str>, options: &InitOptions) -> i32 {
    if options.list {
        io.write_stdout(&starter_list());
        return EXIT_OK;
    }

    let starter = match &options.template {
        Some(id) => match find_starter(id) {
            Some(starter) => starter,
            None => {
                io.write_stderr(&format!(
                    "texfolia init: there's no starter named \"{id}\". Choose one of: {}\n",
                    starter_ids()
                ));
                return EXIT_ERROR;
            }
        },
        None if io.stdin_is_terminal => match prompt_starter(io) {
            Some(starter) => starter,
            None => {
                io.write_stderr("texfolia init: no starter chosen\n");
                return EXIT_ERROR;
            }
        },
        None => {
            io.write_stderr(&format!(
                "texfolia init: pass --template <id> when input isn't a terminal. Choose one of: {}\n",
                starter_ids()
            ));
            return EXIT_ERROR;
        }
    };

    let here = resolve_path(&io.cwd, Path::new("."));
    let dest = resolve_path(&io.cwd, Path::new(dir.unwrap_or(".")));
    if fs::metadata(&dest).is_ok_and(|meta| !meta.is_dir()) {
        io.write_stderr(&format!(
            "texfolia init: {} exists and isn't a folder\n",
            relative_display(&io.cwd, &dest)
        ));
        return EXIT_ERROR;
    }

    let conflicts: Vec<String> = starter
        .files
        .iter()
        .filter_map(|file| blocked_by(&dest, file.path))
        .collect();
    if !conflicts.is_empty() {
        let mut message = format!(
            "texfolia init: {} already has files the {} starter would overwrite, so nothing was written:\n",
            display_dir(&here, &dest),
            starter.title
        );
        let mut seen = Vec::new();
        for conflict in conflicts {
            if !seen.contains(&conflict) {
                message.push_str(&format!("  {conflict}\n"));
                seen.push(conflict);
            }
        }
        message.push_str("Choose an empty or new folder: texfolia init <folder>\n");
        io.write_stderr(&message);
        return EXIT_ERROR;
    }

    let mut writes: Vec<(&str, Vec<u8>)> = starter
        .files
        .iter()
        .map(|file| (file.path, file.contents.to_vec()))
        .collect();
    // The extras never block a project: an existing .gitignore or VS Code
    // setup is the user's, so it's kept and the extra is skipped.
    let extras = [
        (".gitignore", gitignore(starter).into_bytes()),
        (
            ".vscode/extensions.json",
            VSCODE_EXTENSIONS.as_bytes().to_vec(),
        ),
    ];
    for (path, contents) in extras {
        let in_starter = writes.iter().any(|(written, _)| *written == path);
        if !in_starter && blocked_by(&dest, path).is_none() {
            writes.push((path, contents));
        }
    }

    for (path, contents) in &writes {
        if let Err(err) = write_new(&dest.join(path), contents) {
            io.write_stderr(&format!("texfolia init: couldn't write {path}: {err}\n"));
            return EXIT_ERROR;
        }
    }

    let shown = display_dir(&here, &dest);
    let mut message = format!("Created the {} starter in {shown}:\n", starter.title);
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

/// The starters, one per line: `id  description`.
fn starter_list() -> String {
    let width = STARTERS
        .iter()
        .map(|starter| starter.id.len())
        .max()
        .unwrap_or(0);
    STARTERS
        .iter()
        .map(|starter| format!("{:<width$}  {}\n", starter.id, starter.description))
        .collect()
}

fn starter_ids() -> String {
    STARTERS
        .iter()
        .map(|starter| starter.id)
        .collect::<Vec<_>>()
        .join(", ")
}

/// Asks for a starter by number or id until it gets one; `None` at the end of input.
fn prompt_starter(io: &mut CliIO<'_>) -> Option<&'static Starter> {
    let width = STARTERS
        .iter()
        .map(|starter| starter.title.len())
        .max()
        .unwrap_or(0);
    let mut menu = String::from("Choose a starter:\n");
    for (index, starter) in STARTERS.iter().enumerate() {
        menu.push_str(&format!(
            "  {}. {:<width$}  {}\n",
            index + 1,
            starter.title,
            starter.description
        ));
    }
    io.write_stderr(&menu);
    loop {
        io.write_stderr(&format!("Starter (1-{}): ", STARTERS.len()));
        let _ = io.stderr.flush();
        let answer = read_line(io)?;
        let answer = answer.trim();
        let chosen = answer
            .parse::<usize>()
            .ok()
            .and_then(|number| number.checked_sub(1))
            .and_then(|index| STARTERS.get(index))
            .or_else(|| find_starter(answer));
        match chosen {
            Some(starter) => return Some(starter),
            None if answer.is_empty() => {}
            None => io.write_stderr(&format!(
                "\"{answer}\" isn't one of the starters. Type a number from 1 to {}.\n",
                STARTERS.len()
            )),
        }
    }
}

/// Reads one line from standard input, without the newline. `None` at the end of input.
fn read_line(io: &mut CliIO<'_>) -> Option<String> {
    let mut line = Vec::new();
    let mut byte = [0u8; 1];
    loop {
        match io.stdin.read(&mut byte) {
            Ok(0) if line.is_empty() => return None,
            Ok(0) => break,
            Ok(_) if byte[0] == b'\n' => break,
            Ok(_) => line.push(byte[0]),
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => return None,
        }
    }
    Some(String::from_utf8_lossy(&line).into_owned())
}

/// The `.gitignore` for a starter: LaTeX's build output plus the main
/// document's PDF. Other PDFs may be figures, so they stay tracked.
fn gitignore(starter: &Starter) -> String {
    let main = starter
        .files
        .iter()
        .find(|file| file.path == "texfolia.toml")
        .and_then(|file| std::str::from_utf8(file.contents).ok())
        .and_then(|text| parse_config(text, None).config)
        .and_then(|config| config.compile)
        .and_then(|compile| compile.main);
    let mut text = GITIGNORE.to_string();
    if let Some(main) = main {
        let pdf = Path::new(&main).with_extension("pdf");
        text.push_str(&format!("/{}\n", pdf.to_string_lossy().replace('\\', "/")));
    }
    text
}

/// The part of `relative` (a `/`-separated path under `dest`) already taken
/// on disk: the path itself, or a parent of it that isn't a folder.
fn blocked_by(dest: &Path, relative: &str) -> Option<String> {
    let parts: Vec<&str> = relative.split('/').collect();
    let mut path = dest.to_path_buf();
    for (index, part) in parts.iter().enumerate() {
        path.push(part);
        let last = index + 1 == parts.len();
        match fs::symlink_metadata(&path) {
            Err(_) => return None,
            Ok(_) if last => return Some(relative.to_string()),
            Ok(meta) if !meta.is_dir() => return Some(parts[..=index].join("/")),
            Ok(_) => {}
        }
    }
    None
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
