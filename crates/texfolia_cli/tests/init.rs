use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

use tempfile::TempDir;
use texfolia_cli::init::{find_starter, starters};
use texfolia_cli::io::CliIO;
use texfolia_cli::run;

struct Output {
    code: i32,
    stdout: String,
    stderr: String,
}

fn texfolia_with(cwd: &Path, args: &[&str], stdin: &str, terminal: bool) -> Output {
    let args: Vec<String> = args.iter().map(|s| (*s).to_string()).collect();
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    let mut stdin = Cursor::new(stdin.as_bytes());
    let mut io = CliIO {
        cwd: cwd.to_path_buf(),
        stdout: &mut stdout,
        stderr: &mut stderr,
        stdin: &mut stdin,
        stdin_is_terminal: terminal,
    };
    let code = run(&args, &mut io);
    Output {
        code,
        stdout: String::from_utf8(stdout).expect("utf8 stdout"),
        stderr: String::from_utf8(stderr).expect("utf8 stderr"),
    }
}

fn texfolia(cwd: &Path, args: &[&str]) -> Output {
    texfolia_with(cwd, args, "", false)
}

fn starters_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/templates/starters")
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
fn embedded_starters_match_the_web_catalog() {
    // The web app lists src/starters.json, generated from the same folders.
    let json =
        fs::read_to_string(starters_dir().join("../src/starters.json")).expect("starters.json");
    let web: Vec<serde_json::Value> = serde_json::from_str(&json).expect("json");
    let web: Vec<(&str, &str, &str)> = web
        .iter()
        .map(|s| {
            (
                s["id"].as_str().unwrap(),
                s["title"].as_str().unwrap(),
                s["description"].as_str().unwrap(),
            )
        })
        .collect();
    let cli: Vec<(&str, &str, &str)> = starters()
        .iter()
        .map(|s| (s.id, s.title, s.description))
        .collect();
    assert_eq!(cli, web);
}

#[test]
fn list_prints_every_starter_in_order() {
    let dir = TempDir::new().unwrap();
    let res = texfolia(dir.path(), &["init", "--list"]);
    assert_eq!(res.code, 0);
    let ids: Vec<&str> = res
        .stdout
        .lines()
        .map(|line| line.split_whitespace().next().unwrap())
        .collect();
    let expected: Vec<&str> = starters().iter().map(|s| s.id).collect();
    assert_eq!(ids, expected);
    assert!(files_under(dir.path()).is_empty());
}

#[test]
fn every_starter_writes_its_files_and_the_tools_read_its_config() {
    for starter in starters() {
        let cwd = TempDir::new().unwrap();
        let res = texfolia(cwd.path(), &["init", "project", "--template", starter.id]);
        assert_eq!(res.code, 0, "{}: {}", starter.id, res.stderr);
        assert!(res.stdout.contains(&format!(
            "Created the {} starter in project:",
            starter.title
        )));
        assert!(res.stdout.contains("code project"));

        let project = cwd.path().join("project");
        let source = starters_dir().join(starter.id).join("files");
        let mut expected = files_under(&source);
        expected.push(".gitignore".into());
        expected.push(".vscode/extensions.json".into());
        expected.sort();
        assert_eq!(files_under(&project), expected, "{}", starter.id);
        for path in files_under(&source) {
            assert_eq!(
                fs::read(project.join(&path)).unwrap(),
                fs::read(source.join(&path)).unwrap(),
                "{}/{path}",
                starter.id
            );
        }

        let extensions: serde_json::Value = serde_json::from_str(
            &fs::read_to_string(project.join(".vscode/extensions.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(extensions["recommendations"][0], "texfolia.texfolia-vscode");
        let gitignore = fs::read_to_string(project.join(".gitignore")).unwrap();
        assert!(
            gitignore.lines().any(|line| line == "/main.pdf"),
            "{gitignore}"
        );
        assert!(!gitignore.lines().any(|line| line == "*.pdf"));

        // The generated project is ready for the formatter and linter: its
        // texfolia.toml is valid and its files are already clean.
        let lint = texfolia(&project, &["lint", "--no-cache", "--error-on-warnings"]);
        assert_eq!(
            lint.code, 0,
            "{} lint: {}{}",
            starter.id, lint.stdout, lint.stderr
        );
        let fmt = texfolia(&project, &["fmt", "--check", "--no-cache"]);
        assert_eq!(
            fmt.code, 0,
            "{} fmt: {}{}",
            starter.id, fmt.stdout, fmt.stderr
        );
        assert!(!fmt.stderr.contains("texfolia.toml"), "{}", fmt.stderr);
    }
}

#[test]
fn writes_into_the_current_folder_by_default() {
    let cwd = TempDir::new().unwrap();
    let res = texfolia(cwd.path(), &["init", "--template=article"]);
    assert_eq!(res.code, 0, "{}", res.stderr);
    assert!(res.stdout.contains("in the current folder"));
    assert!(res.stdout.contains("code ."));
    assert!(cwd.path().join("main.tex").is_file());
}

#[test]
fn writes_into_a_folder_with_other_files_and_keeps_its_gitignore() {
    let cwd = TempDir::new().unwrap();
    fs::write(cwd.path().join("notes.md"), "keep").unwrap();
    fs::write(cwd.path().join(".gitignore"), "mine\n").unwrap();
    let res = texfolia(cwd.path(), &["init", "-t", "slides"]);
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
    let cwd = TempDir::new().unwrap();
    fs::write(cwd.path().join("main.tex"), "mine").unwrap();
    let res = texfolia(cwd.path(), &["init", "-t", "article"]);
    assert_eq!(res.code, 2);
    assert!(res.stderr.contains("  main.tex\n"), "{}", res.stderr);
    assert!(res.stderr.contains("nothing was written"));
    assert_eq!(files_under(cwd.path()), vec!["main.tex"]);
    assert_eq!(
        fs::read_to_string(cwd.path().join("main.tex")).unwrap(),
        "mine"
    );
}

#[test]
fn a_file_in_place_of_a_starter_folder_is_a_conflict() {
    let cwd = TempDir::new().unwrap();
    fs::write(cwd.path().join("chapters"), "not a folder").unwrap();
    let res = texfolia(cwd.path(), &["init", "-t", "thesis"]);
    assert_eq!(res.code, 2);
    assert_eq!(
        res.stderr.matches("  chapters\n").count(),
        1,
        "{}",
        res.stderr
    );
    assert_eq!(files_under(cwd.path()), vec!["chapters"]);
}

#[test]
fn rejects_a_destination_that_is_a_file() {
    let cwd = TempDir::new().unwrap();
    fs::write(cwd.path().join("paper"), "").unwrap();
    let res = texfolia(cwd.path(), &["init", "paper", "-t", "article"]);
    assert_eq!(res.code, 2);
    assert!(res.stderr.contains("isn't a folder"));
}

#[test]
fn rejects_an_unknown_starter() {
    let cwd = TempDir::new().unwrap();
    let res = texfolia(cwd.path(), &["init", "-t", "letter"]);
    assert_eq!(res.code, 2);
    assert!(res.stderr.contains("no starter named \"letter\""));
    assert!(res.stderr.contains("article, two-column, thesis, slides"));
    assert!(files_under(cwd.path()).is_empty());
}

#[test]
fn needs_a_template_without_a_terminal() {
    let cwd = TempDir::new().unwrap();
    let res = texfolia(cwd.path(), &["init", "paper"]);
    assert_eq!(res.code, 2);
    assert!(res.stderr.contains("--template"));
    assert!(!cwd.path().join("paper").exists());
}

#[test]
fn asks_for_a_starter_on_a_terminal() {
    let cwd = TempDir::new().unwrap();
    let res = texfolia_with(cwd.path(), &["init", "paper"], "\nletter\n3\n", true);
    assert_eq!(res.code, 0, "{}", res.stderr);
    assert!(res.stderr.contains("Choose a starter:\n  1. Article"));
    assert!(res.stderr.contains("\"letter\" isn't one of the starters"));
    assert!(res.stdout.contains("Created the Thesis starter"));
    assert!(cwd.path().join("paper/chapters/introduction.tex").is_file());

    let by_id = texfolia_with(cwd.path(), &["init", "slides"], "slides\r\n", true);
    assert_eq!(by_id.code, 0, "{}", by_id.stderr);
    assert!(by_id.stdout.contains("Created the Slides starter"));
}

#[test]
fn stops_asking_at_the_end_of_input() {
    let cwd = TempDir::new().unwrap();
    let res = texfolia_with(cwd.path(), &["init", "paper"], "nope\n", true);
    assert_eq!(res.code, 2);
    assert!(res.stderr.ends_with("texfolia init: no starter chosen\n"));
    assert!(!cwd.path().join("paper").exists());
}

#[test]
fn rejects_extra_arguments() {
    let cwd = TempDir::new().unwrap();
    assert_eq!(
        texfolia(cwd.path(), &["init", "a", "b", "-t", "article"]).code,
        2
    );
    assert_eq!(texfolia(cwd.path(), &["init", "--force"]).code, 2);
    assert_eq!(texfolia(cwd.path(), &["init", "-t"]).code, 2);
    assert!(files_under(cwd.path()).is_empty());
    assert!(find_starter("article").is_some());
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
