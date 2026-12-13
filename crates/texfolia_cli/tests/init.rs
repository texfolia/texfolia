use std::fs;
use std::io::Cursor;
use std::path::Path;

use tempfile::TempDir;
use texfolia_cli::init::PROJECT_FILES;
use texfolia_cli::io::CliIO;
use texfolia_cli::run;

struct Output {
    code: i32,
    stdout: String,
    stderr: String,
}

fn texfolia(cwd: &Path, args: &[&str]) -> Output {
    let args: Vec<String> = args.iter().map(|s| (*s).to_string()).collect();
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    let mut stdin = Cursor::new(Vec::new());
    let mut io = CliIO {
        cwd: cwd.to_path_buf(),
        stdout: &mut stdout,
        stderr: &mut stderr,
        stdin: &mut stdin,
    };
    let code = run(&args, &mut io);
    Output {
        code,
        stdout: String::from_utf8(stdout).expect("utf8 stdout"),
        stderr: String::from_utf8(stderr).expect("utf8 stderr"),
    }
}

/// Every file under `dir`, as sorted `/`-separated relative paths.
fn files_under(dir: &Path) -> Vec<String> {
    fn walk(base: &Path, dir: &Path, out: &mut Vec<String>) {
        for entry in fs::read_dir(dir).expect("read_dir") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                walk(base, &path, out);
            } else {
                let rel = path.strip_prefix(base).expect("relative");
                let parts: Vec<_> = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy())
                    .collect();
                out.push(parts.join("/"));
            }
        }
    }
    let mut out = Vec::new();
    if dir.exists() {
        walk(dir, dir, &mut out);
    }
    out.sort();
    out
}

#[test]
fn writes_a_project_the_tools_read() {
    let cwd = TempDir::new().unwrap();
    let res = texfolia(cwd.path(), &["init", "project"]);
    assert_eq!(res.code, 0, "{}", res.stderr);
    assert!(res.stdout.contains("Created a project in project:"));
    assert!(res.stdout.contains("code project"));

    let project = cwd.path().join("project");
    assert_eq!(
        files_under(&project),
        vec![
            ".gitignore",
            ".vscode/extensions.json",
            "main.tex",
            "texfolia.toml"
        ]
    );
    for (path, contents) in PROJECT_FILES {
        assert_eq!(fs::read_to_string(project.join(path)).unwrap(), *contents);
    }

    let extensions: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(project.join(".vscode/extensions.json")).unwrap())
            .unwrap();
    assert_eq!(extensions["recommendations"][0], "texfolia.texfolia-vscode");
    let gitignore = fs::read_to_string(project.join(".gitignore")).unwrap();
    assert!(
        gitignore.lines().any(|line| line == "/main.pdf"),
        "{gitignore}"
    );
    assert!(!gitignore.lines().any(|line| line == "*.pdf"));

    // The new project is ready for the formatter and linter: its
    // texfolia.toml is valid and main.tex is already clean.
    let lint = texfolia(&project, &["lint", "--no-cache", "--error-on-warnings"]);
    assert_eq!(lint.code, 0, "lint: {}{}", lint.stdout, lint.stderr);
    let fmt = texfolia(&project, &["fmt", "--check", "--no-cache"]);
    assert_eq!(fmt.code, 0, "fmt: {}{}", fmt.stdout, fmt.stderr);
    assert!(!fmt.stderr.contains("texfolia.toml"), "{}", fmt.stderr);
}

#[test]
fn writes_into_the_current_folder_by_default() {
    let cwd = TempDir::new().unwrap();
    let res = texfolia(cwd.path(), &["init"]);
    assert_eq!(res.code, 0, "{}", res.stderr);
    assert!(res.stdout.contains("in the current folder"));
    assert!(res.stdout.contains("code ."));
    assert!(cwd.path().join("main.tex").is_file());
    assert!(cwd.path().join("texfolia.toml").is_file());
}

#[test]
fn writes_into_a_folder_with_other_files_and_keeps_its_gitignore() {
    let cwd = TempDir::new().unwrap();
    fs::write(cwd.path().join("notes.md"), "keep").unwrap();
    fs::write(cwd.path().join(".gitignore"), "mine\n").unwrap();
    let res = texfolia(cwd.path(), &["init"]);
    assert_eq!(res.code, 0, "{}", res.stderr);
    assert!(!res.stdout.contains(".gitignore"));
    assert_eq!(
        fs::read_to_string(cwd.path().join(".gitignore")).unwrap(),
        "mine\n"
    );
    assert_eq!(
        fs::read_to_string(cwd.path().join("notes.md")).unwrap(),
        "keep"
    );
    assert!(cwd.path().join(".vscode/extensions.json").is_file());
}

#[test]
fn refuses_to_overwrite_and_writes_nothing() {
    for existing in ["main.tex", "texfolia.toml"] {
        let cwd = TempDir::new().unwrap();
        fs::write(cwd.path().join(existing), "mine").unwrap();
        let res = texfolia(cwd.path(), &["init"]);
        assert_eq!(res.code, 2);
        assert!(
            res.stderr.contains(&format!("  {existing}\n")),
            "{}",
            res.stderr
        );
        assert!(res.stderr.contains("nothing was written"));
        assert_eq!(files_under(cwd.path()), vec![existing]);
        assert_eq!(
            fs::read_to_string(cwd.path().join(existing)).unwrap(),
            "mine"
        );
    }
}

#[test]
fn a_file_in_place_of_the_vscode_folder_is_kept() {
    let cwd = TempDir::new().unwrap();
    fs::write(cwd.path().join(".vscode"), "not a folder").unwrap();
    let res = texfolia(cwd.path(), &["init"]);
    assert_eq!(res.code, 0, "{}", res.stderr);
    assert!(!res.stdout.contains(".vscode"));
    assert_eq!(
        fs::read_to_string(cwd.path().join(".vscode")).unwrap(),
        "not a folder"
    );
}

#[test]
fn rejects_a_destination_that_is_a_file() {
    let cwd = TempDir::new().unwrap();
    fs::write(cwd.path().join("paper"), "").unwrap();
    let res = texfolia(cwd.path(), &["init", "paper"]);
    assert_eq!(res.code, 2);
    assert!(res.stderr.contains("isn't a folder"));
}

#[test]
fn rejects_extra_arguments() {
    let cwd = TempDir::new().unwrap();
    assert_eq!(texfolia(cwd.path(), &["init", "a", "b"]).code, 2);
    assert_eq!(texfolia(cwd.path(), &["init", "--force"]).code, 2);
    assert_eq!(texfolia(cwd.path(), &["init", "-t", "article"]).code, 2);
    assert!(files_under(cwd.path()).is_empty());
}

#[test]
fn help_mentions_init() {
    let cwd = TempDir::new().unwrap();
    assert!(
        texfolia(cwd.path(), &["--help"])
            .stdout
            .contains("init [folder]")
    );
    let help = texfolia(cwd.path(), &["init", "--help"]);
    assert_eq!(help.code, 0);
    assert!(help.stdout.starts_with("Usage: texfolia init"));
}
