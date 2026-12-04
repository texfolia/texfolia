use std::fs;
use std::io::Cursor;
use std::path::Path;
use std::process::Command;

use tempfile::TempDir;
use texfolia_cli::fmt::fmt_diagnostics;
use texfolia_cli::io::CliIO;
use texfolia_cli::{VERSION, run};
use texfolia_core::diagnostics::{Diagnostic, Location, RuleLevel};

const MESSY: &str = "\\begin{itemize}\n\\item Hello\n\\end{itemize}\n";
const TWO_SPACES: &str = "\\begin{itemize}\n  \\item Hello\n\\end{itemize}\n";
const FOUR_SPACES: &str = "\\begin{itemize}\n    \\item Hello\n\\end{itemize}\n";
const SLOPPY: &str = "Wait... see figure \\ref{a} and \"this\".\n";

struct Output {
    code: i32,
    stdout: String,
    stderr: String,
}

fn project(files: &[(&str, &str)]) -> TempDir {
    let dir = TempDir::new().expect("tempdir");
    for (rel, content) in files {
        let full = dir.path().join(rel);
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent).expect("create_dir_all");
        }
        fs::write(full, content).expect("write");
    }
    dir
}

fn texfolia(cwd: &Path, args: &[&str], stdin_str: &str) -> Output {
    let args: Vec<String> = args.iter().map(|s| (*s).to_string()).collect();
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    let mut stdin = Cursor::new(stdin_str.as_bytes());
    let mut io = CliIO {
        cwd: cwd.to_path_buf(),
        stdout: &mut stdout,
        stderr: &mut stderr,
        stdin: &mut stdin,
        stdin_is_terminal: false,
    };
    let code = run(&args, &mut io);
    Output {
        code,
        stdout: String::from_utf8(stdout).expect("utf8 stdout"),
        stderr: String::from_utf8(stderr).expect("utf8 stderr"),
    }
}

fn read(root: &Path, rel: &str) -> String {
    fs::read_to_string(root.join(rel)).expect("read")
}

// --- Ported from packages/cli/src/index.test.ts ---

#[test]
fn fmt_formats_latex_files_under_directory_and_leaves_others() {
    let root = project(&[
        ("main.tex", MESSY),
        ("chapters/one.tex", MESSY),
        ("refs.bib", "@article{a,\ntitle={A}}\n"),
        ("notes.txt", MESSY),
        (".hidden/skip.tex", MESSY),
        ("node_modules/pkg/skip.tex", MESSY),
    ]);
    let res = texfolia(root.path(), &["fmt", "--no-cache"], "");
    assert_eq!(res.code, 0, "stderr: {}", res.stderr);
    assert_eq!(read(root.path(), "main.tex"), TWO_SPACES);
    assert_eq!(read(root.path(), "chapters/one.tex"), TWO_SPACES);
    assert_eq!(read(root.path(), "notes.txt"), MESSY);
    assert_eq!(read(root.path(), ".hidden/skip.tex"), MESSY);
    assert_eq!(read(root.path(), "node_modules/pkg/skip.tex"), MESSY);
    assert_eq!(res.stdout, "2 files reformatted, 1 file left unchanged\n");
}

#[test]
fn fmt_reads_fmt_from_nearest_texfolia_toml() {
    let root = project(&[
        ("texfolia.toml", "[fmt]\ntabsize = 4\n"),
        ("main.tex", MESSY),
        (
            "appendix/texfolia.toml",
            "[fmt]\ntabchar = 'tab'\ntabsize = 1\n",
        ),
        ("appendix/a.tex", MESSY),
        ("appendix/deep/b.tex", MESSY),
    ]);
    let res = texfolia(
        &root.path().join("appendix"),
        &["fmt", "--no-cache", ".."],
        "",
    );
    assert_eq!(res.code, 0, "stderr: {}", res.stderr);
    assert_eq!(read(root.path(), "main.tex"), FOUR_SPACES);
    let tab = "\\begin{itemize}\n\t\\item Hello\n\\end{itemize}\n";
    assert_eq!(read(root.path(), "appendix/a.tex"), tab);
    assert_eq!(read(root.path(), "appendix/deep/b.tex"), tab);
}

#[test]
fn config_flag_replaces_nearest_config() {
    let root = project(&[
        ("texfolia.toml", "[fmt]\ntabsize = 4\n"),
        ("other.toml", "[fmt]\ntabsize = 3\n"),
        ("main.tex", MESSY),
    ]);
    let res = texfolia(
        root.path(),
        &["fmt", "--no-cache", "--config", "other.toml", "main.tex"],
        "",
    );
    assert_eq!(res.code, 0);
    assert!(read(root.path(), "main.tex").contains("\n   \\item"));
}

#[test]
fn check_lists_files_that_would_change_and_writes_nothing() {
    let root = project(&[("a.tex", MESSY), ("b.tex", TWO_SPACES)]);
    let res = texfolia(root.path(), &["fmt", "--no-cache", "--check"], "");
    assert_eq!(res.code, 1);
    assert_eq!(
        res.stdout,
        "Would reformat: a.tex\n1 file would be reformatted, 1 file already formatted\n"
    );
    assert_eq!(read(root.path(), "a.tex"), MESSY);
    assert_eq!(
        texfolia(root.path(), &["fmt", "--no-cache", "--check", "b.tex"], "").code,
        0
    );
}

#[test]
fn invalid_config_stops_fmt_before_writing() {
    let root = project(&[
        ("texfolia.toml", "[fmt]\ntabsize = 300\ncolour = 'red'\n"),
        ("main.tex", MESSY),
    ]);
    let res = texfolia(root.path(), &["fmt", "--no-cache"], "");
    assert_eq!(res.code, 2);
    assert!(
        res.stderr
            .contains("texfolia.toml:2:1: error[invalid-value]"),
        "stderr: {}",
        res.stderr
    );
    assert!(
        res.stderr.contains("texfolia.toml:3:1: error[unknown-key]"),
        "stderr: {}",
        res.stderr
    );
    assert_eq!(read(root.path(), "main.tex"), MESSY);

    let missing = texfolia(root.path(), &["fmt", "--config", "nope.toml"], "");
    assert_eq!(missing.code, 2);
    assert!(
        missing.stderr.contains("nope.toml:1: error[not-found]"),
        "stderr: {}",
        missing.stderr
    );
}

#[test]
fn stdin_formats_standard_input_with_config_in_cwd() {
    let root = project(&[("texfolia.toml", "[fmt]\ntabsize = 4\n")]);
    let res = texfolia(root.path(), &["fmt", "--stdin"], MESSY);
    assert_eq!(res.code, 0);
    assert_eq!(res.stdout, FOUR_SPACES);
    assert_eq!(
        texfolia(root.path(), &["fmt", "--stdin", "--check"], MESSY).code,
        1
    );
    assert_eq!(
        texfolia(root.path(), &["fmt", "--stdin", "a.tex"], "").code,
        2
    );
}

#[test]
fn fmt_shows_tex_fmt_warnings_as_diagnostics_unless_quiet() {
    let root = project(&[("main.tex", "a \\end{x}\n")]);
    let res = texfolia(root.path(), &["fmt", "--no-cache"], "");
    assert_eq!(res.code, 0);
    assert!(
        res.stderr
            .contains("main.tex:2: warning[tex-fmt]: Line 2 (1). Indent is negative."),
        "stderr: {}",
        res.stderr
    );
    fs::write(root.path().join("main.tex"), "a \\end{x}\n").unwrap();
    assert_eq!(
        texfolia(root.path(), &["fmt", "--no-cache", "-q"], "").stderr,
        ""
    );
}

#[test]
fn fmt_diagnostics_finds_line_in_each_message() {
    assert_eq!(
        fmt_diagnostics(
            "Indent does not return to zero. Last non-indented line is line 7 \nOther\n",
            Some("a.tex"),
        ),
        vec![
            Diagnostic {
                source: "fmt",
                code: "tex-fmt",
                severity: RuleLevel::Warning,
                message: "Indent does not return to zero. Last non-indented line is line 7"
                    .to_string(),
                path: Some("a.tex".to_string()),
                location: Location::line(7),
                fixes: Vec::new(),
            },
            Diagnostic {
                source: "fmt",
                code: "tex-fmt",
                severity: RuleLevel::Warning,
                message: "Other".to_string(),
                path: Some("a.tex".to_string()),
                location: Location::line(1),
                fixes: Vec::new(),
            },
        ]
    );
}

#[test]
fn missing_paths_unknown_commands_and_bad_options_fail_with_status_2() {
    let root = project(&[("a.tex", MESSY)]);
    let missing = texfolia(root.path(), &["fmt", "--no-cache", "nope.tex", "a.tex"], "");
    assert_eq!(missing.code, 2);
    assert!(
        missing
            .stderr
            .contains("nope.tex: No such file or directory"),
        "stderr: {}",
        missing.stderr
    );
    assert_eq!(read(root.path(), "a.tex"), TWO_SPACES);
    assert_eq!(texfolia(root.path(), &["nope"], "").code, 2);
    assert_eq!(texfolia(root.path(), &["fmt", "--wat"], "").code, 2);
    assert_eq!(texfolia(root.path(), &[], "").code, 2);
    assert_eq!(texfolia(root.path(), &["--help"], "").code, 0);
    assert!(
        texfolia(root.path(), &["fmt", "--help"], "")
            .stdout
            .contains("texfolia fmt")
    );
    assert_eq!(
        texfolia(root.path(), &["--version"], "").stdout,
        format!("{VERSION}\n")
    );
}

// --- Ported from packages/cli/src/lint.test.ts ---

#[test]
fn lint_reports_problems_in_tex_files_with_summary() {
    let root = project(&[
        ("main.tex", SLOPPY),
        ("chapters/one.tex", "Fine.\n"),
        ("style.sty", SLOPPY),
        ("node_modules/x/a.tex", SLOPPY),
    ]);
    let res = texfolia(root.path(), &["lint", "--no-cache"], "");
    assert_eq!(res.code, 0, "stderr: {}", res.stderr);
    assert_eq!(
        res.stdout,
        [
            "main.tex:1:5: warning[ellipsis]: Use \\dots for an ellipsis; three periods are spaced too tightly",
            "main.tex:1:19: warning[nonbreaking-space]: Use ~ before \\ref so a line break can't separate it from the word before",
            "main.tex:1:32: warning[straight-double-quotes]: Use `` and '' for quotation marks; \" prints a closing quote at both ends",
            "Found 3 problems (3 warnings) in 2 files.",
            "2 fixable with --fix, 1 more with --unsafe-fixes.",
            "",
        ]
        .join("\n")
    );
    assert_eq!(read(root.path(), "main.tex"), SLOPPY);
}

#[test]
fn errors_exit_with_status_1_and_warnings_do_with_error_on_warnings() {
    let root = project(&[("a.tex", "\\begin{itemize}\n")]);
    let res = texfolia(root.path(), &["lint", "--no-cache"], "");
    assert_eq!(res.code, 1);
    assert!(
        res.stdout.contains("Found 1 problem (1 error) in 1 file."),
        "stdout: {}",
        res.stdout
    );

    let warnings = project(&[("a.tex", "Wait...\n")]);
    assert_eq!(
        texfolia(warnings.path(), &["lint", "--no-cache"], "").code,
        0
    );
    assert_eq!(
        texfolia(
            warnings.path(),
            &["lint", "--no-cache", "--error-on-warnings"],
            ""
        )
        .code,
        1
    );
}

#[test]
fn fix_writes_safe_fixes_and_unsafe_fixes_the_rest() {
    let root = project(&[("main.tex", SLOPPY)]);
    let fixed = texfolia(root.path(), &["lint", "--no-cache", "--fix"], "");
    assert_eq!(fixed.code, 0);
    assert_eq!(
        read(root.path(), "main.tex"),
        "Wait\\dots{} see figure~\\ref{a} and \"this\".\n"
    );
    assert!(fixed.stdout.contains("Fixed 2 problems in 1 file."));
    assert!(fixed.stdout.contains("1 with --unsafe-fixes."));

    texfolia(root.path(), &["lint", "--no-cache", "--unsafe-fixes"], "");
    assert_eq!(
        read(root.path(), "main.tex"),
        "Wait\\dots{} see figure~\\ref{a} and ``this''.\n"
    );
}

#[test]
fn lint_rules_from_nearest_texfolia_toml_with_unknown_codes_warned() {
    let root = project(&[
        (
            "texfolia.toml",
            "[lint.rules]\nellipsis = \"off\"\nnonbreaking-space = \"error\"\nelipsis = \"off\"\n",
        ),
        ("main.tex", SLOPPY),
    ]);
    let res = texfolia(root.path(), &["lint", "--no-cache"], "");
    assert_eq!(res.code, 1);
    assert!(!res.stdout.contains("ellipsis"));
    assert!(res.stdout.contains("error[nonbreaking-space]"));
    assert_eq!(
        res.stderr,
        "texfolia.toml:4:1: warning[unknown-rule]: lint.rules: No rule is named \u{201c}elipsis\u{201d}\n"
    );
}

#[test]
fn invalid_config_stops_lint() {
    let root = project(&[
        ("texfolia.toml", "[lint.rules]\nellipsis = \"loud\"\n"),
        ("main.tex", SLOPPY),
    ]);
    let res = texfolia(root.path(), &["lint", "--no-cache", "--fix"], "");
    assert_eq!(res.code, 2);
    assert!(
        res.stderr
            .contains("texfolia.toml:2:1: error[invalid-value]")
    );
    assert_eq!(read(root.path(), "main.tex"), SLOPPY);
}

#[test]
fn stdin_lints_standard_input_and_with_fix_prints_fixed_text() {
    let root = project(&[]);
    let checked = texfolia(root.path(), &["lint", "--stdin"], "Wait...\n");
    assert!(checked.stdout.contains("<input>:1:5: warning[ellipsis]"));

    let fixed = texfolia(root.path(), &["lint", "--stdin", "--fix"], "Wait...\n");
    assert_eq!(fixed.stdout, "Wait\\dots{}\n");
    assert!(fixed.stderr.contains("Fixed 1 problem in 1 file."));
}

#[test]
fn format_json_prints_diagnostics_as_array() {
    let root = project(&[("main.tex", "Wait...\n")]);
    let res = texfolia(root.path(), &["lint", "--no-cache", "--format", "json"], "");
    assert_eq!(res.code, 0);
    let parsed: serde_json::Value = serde_json::from_str(&res.stdout).expect("valid json");
    assert_eq!(
        parsed,
        serde_json::json!([
            {
                "source": "lint",
                "code": "ellipsis",
                "severity": "warning",
                "message": "Use \\dots for an ellipsis; three periods are spaced too tightly",
                "path": "main.tex",
                "line": 1,
                "column": 5,
                "endLine": 1,
                "endColumn": 8,
                "fixes": [
                    {
                        "title": "Use \\dots",
                        "edits": [
                            {
                                "line": 1,
                                "column": 5,
                                "endLine": 1,
                                "endColumn": 8,
                                "text": "\\dots{}",
                            }
                        ],
                        "safe": true,
                    }
                ]
            }
        ])
    );
    assert_eq!(
        texfolia(root.path(), &["lint", "--format", "xml"], "").code,
        2
    );
}

// --- New NAT-541 features: .gitignore, \input/\include, caching, binary ---

#[test]
fn directory_walk_respects_gitignore() {
    let root = project(&[
        (".gitignore", "generated/\nignored.tex\n"),
        ("main.tex", "Wait...\n"),
        ("ignored.tex", "Wait...\n"),
        ("generated/out.tex", "Wait...\n"),
    ]);
    let res = texfolia(root.path(), &["lint", "--no-cache"], "");
    assert_eq!(res.code, 0);
    assert!(res.stdout.contains("main.tex:1:5"));
    assert!(!res.stdout.contains("ignored.tex"));
    assert!(!res.stdout.contains("generated/out.tex"));
    assert!(res.stdout.contains("in 1 file."));
}

#[test]
fn lint_follows_input_and_include_for_cross_file_mismatches() {
    // Valid across files: main.tex opens itemize, part.tex closes it -> no error!
    let valid = project(&[
        ("main.tex", "\\begin{itemize}\n\\input{part}\n"),
        ("part.tex", "\\item Hello\n\\end{itemize}\n"),
    ]);
    let res = texfolia(valid.path(), &["lint", "--no-cache"], "");
    assert_eq!(res.code, 0, "stdout: {}", res.stdout);
    assert!(
        res.stdout.contains("No problems found"),
        "expected no false positives across \\input, got: {}",
        res.stdout
    );

    // Mismatch across files: main.tex opens itemize, chapters/part.tex closes enumerate!
    let mismatch = project(&[
        ("main.tex", "\\begin{itemize}\n\\include{chapters/part}\n"),
        ("chapters/part.tex", "\\item Hello\n\\end{enumerate}\n"),
    ]);
    let res = texfolia(mismatch.path(), &["lint", "--no-cache", "main.tex"], "");
    assert_eq!(res.code, 1, "stdout: {}", res.stdout);
    assert!(
        res.stdout
            .contains("chapters/part.tex:2:1: error[unmatched-environment]"),
        "expected mismatch attributed to chapters/part.tex, got: {}",
        res.stdout
    );

    // Cycle detection: a.tex inputs b.tex inputs a.tex does not hang!
    let cycle = project(&[
        ("a.tex", "\\input{b}\nWait...\n"),
        ("b.tex", "\\input{a}\n"),
    ]);
    let res = texfolia(cycle.path(), &["lint", "--no-cache"], "");
    assert_eq!(res.code, 0);
    assert!(res.stdout.contains("a.tex:2:5: warning[ellipsis]"));
}

#[test]
fn cache_returns_identical_results_and_invalidates_on_change() {
    let cache_dir = TempDir::new().expect("cache tempdir");
    let root = project(&[("main.tex", "Wait...\n"), ("clean.tex", "Fine.\n")]);

    let bin = env!("CARGO_BIN_EXE_texfolia");
    let run_bin = |args: &[&str]| {
        Command::new(bin)
            .current_dir(root.path())
            .env("TEXFOLIA_CACHE_DIR", cache_dir.path())
            .args(args)
            .output()
            .expect("spawn texfolia")
    };

    // Cold lint run populates cache.
    let first = run_bin(&["lint"]);
    assert_eq!(first.status.code(), Some(0));
    let first_stdout = String::from_utf8(first.stdout).unwrap();
    assert!(first_stdout.contains("main.tex:1:5: warning[ellipsis]"));

    // Warm lint run hits cache and returns identical output.
    let second = run_bin(&["lint"]);
    assert_eq!(second.status.code(), Some(0));
    assert_eq!(String::from_utf8(second.stdout).unwrap(), first_stdout);

    // Editing main.tex invalidates cache.
    fs::write(root.path().join("main.tex"), "All good.\n").unwrap();
    let third = run_bin(&["lint"]);
    assert_eq!(third.status.code(), Some(0));
    assert!(
        String::from_utf8(third.stdout)
            .unwrap()
            .contains("No problems found in 2 files.")
    );

    // Adding a texfolia.toml invalidates cache too.
    fs::write(root.path().join("main.tex"), "Wait...\n").unwrap();
    let fourth = run_bin(&["lint"]);
    assert!(
        String::from_utf8(fourth.stdout)
            .unwrap()
            .contains("warning[ellipsis]")
    );

    fs::write(
        root.path().join("texfolia.toml"),
        "[lint.rules]\nellipsis = \"off\"\n",
    )
    .unwrap();
    let fifth = run_bin(&["lint"]);
    assert!(
        String::from_utf8(fifth.stdout)
            .unwrap()
            .contains("No problems found in 2 files.")
    );
}

#[test]
fn lsp_subcommand_speaks_jsonrpc_over_stdio() {
    use std::io::Write as _;
    use std::process::{Command, Stdio};

    let bin = env!("CARGO_BIN_EXE_texfolia");

    // --help exits 0 and documents the subcommand.
    let help = Command::new(bin).args(["lsp", "--help"]).output().unwrap();
    assert_eq!(help.status.code(), Some(0));
    assert!(
        String::from_utf8(help.stdout)
            .unwrap()
            .contains("texfolia lsp")
    );

    // Real stdio LSP initialize -> shutdown -> exit handshake.
    let mut child = Command::new(bin)
        .args(["lsp", "--stdio"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();

    let mut stdin = child.stdin.take().unwrap();
    let frame = |body: &str| format!("Content-Length: {}\r\n\r\n{body}", body.len());

    let init = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"capabilities":{}}}"#;
    let initialized = r#"{"jsonrpc":"2.0","method":"initialized","params":{}}"#;
    let shutdown = r#"{"jsonrpc":"2.0","id":2,"method":"shutdown","params":null}"#;
    let exit = r#"{"jsonrpc":"2.0","method":"exit","params":null}"#;

    write!(
        stdin,
        "{}{}{}{}",
        frame(init),
        frame(initialized),
        frame(shutdown),
        frame(exit)
    )
    .unwrap();
    drop(stdin);

    let output = child.wait_with_output().unwrap();
    assert_eq!(
        output.status.code(),
        Some(0),
        "stderr: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let stdout = String::from_utf8(output.stdout).unwrap();
    assert!(stdout.contains("\"documentFormattingProvider\":true"));
    assert!(stdout.contains("\"source.fixAll.texfolia\""));
}
