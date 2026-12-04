use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};

/// Standard I/O streams and working directory for a CLI invocation,
/// allowing both the real binary and in-process tests to run the same code.
pub struct CliIO<'a> {
    pub cwd: PathBuf,
    pub stdout: &'a mut dyn Write,
    pub stderr: &'a mut dyn Write,
    pub stdin: &'a mut dyn Read,
    /// Whether standard input is a terminal, so commands may prompt for input.
    pub stdin_is_terminal: bool,
}

impl<'a> CliIO<'a> {
    pub fn write_stdout(&mut self, text: &str) {
        let _ = self.stdout.write_all(text.as_bytes());
    }

    pub fn write_stderr(&mut self, text: &str) {
        let _ = self.stderr.write_all(text.as_bytes());
    }

    pub fn read_stdin(&mut self) -> io::Result<String> {
        let mut buf = String::new();
        self.stdin.read_to_string(&mut buf)?;
        Ok(buf)
    }
}

/// Resolves `path` against `cwd` and lexically normalizes `.` and `..` components
/// without requiring the path to exist on disk.
pub fn resolve_path(cwd: &Path, path: &Path) -> PathBuf {
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    normalize_lexical(&joined)
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if matches!(out.components().next_back(), Some(Component::Normal(_))) {
                    out.pop();
                } else if !out.has_root() {
                    out.push(comp);
                }
            }
            other => out.push(other),
        }
    }
    out
}

/// Computes a display path for `target` relative to `base` (like Node's `path.relative`),
/// falling back to `target` if they have different roots/prefixes.
pub fn relative_display(base: &Path, target: &Path) -> String {
    let base = normalize_lexical(base);
    let target = normalize_lexical(target);
    let base_comps: Vec<Component<'_>> = base.components().collect();
    let target_comps: Vec<Component<'_>> = target.components().collect();

    let mut common = 0;
    while common < base_comps.len()
        && common < target_comps.len()
        && base_comps[common] == target_comps[common]
    {
        common += 1;
    }

    if common == 0 && (base.is_absolute() || target.is_absolute()) {
        return target.to_string_lossy().into_owned();
    }

    let mut rel = PathBuf::new();
    for _ in common..base_comps.len() {
        rel.push("..");
    }
    for comp in &target_comps[common..] {
        rel.push(comp);
    }

    let s = rel.to_string_lossy().into_owned();
    if s.is_empty() {
        target.to_string_lossy().into_owned()
    } else {
        s
    }
}
