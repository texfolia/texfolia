use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use texfolia_core::config::lint_config_diagnostics;
use texfolia_core::diagnostics::{
    Diagnostic, RuleLevel, apply_fixes, format_diagnostic, sort_diagnostics,
};
use texfolia_core::{
    FixRun, IncludeDirective, LintOptions, SplicedFile, SplicedSegment, find_includes, fix, lint,
    lint_spliced,
};

use crate::cache::{CachedDiagnostic, DepStamp, FileCache, FileStamp, LintCacheEntry};
use crate::config::{ConfigFinder, LoadedConfig, report_invalid_configs};
use crate::files::collect_files;
use crate::io::{CliIO, relative_display, resolve_path};

/// The files `texfolia lint` checks when it searches a directory.
pub const LINT_EXTENSIONS: &[&str] = &[".tex", ".ltx"];

/// Exit codes: no errors, problems found, or something failed.
pub const LINT_EXIT_OK: i32 = 0;
pub const LINT_EXIT_PROBLEMS: i32 = 1;
pub const LINT_EXIT_ERROR: i32 = 2;

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum OutputFormat {
    #[default]
    Text,
    Json,
}

#[derive(Clone, Debug, Default)]
pub struct LintCommandOptions {
    pub fix: bool,
    pub unsafe_fixes: bool,
    pub stdin: bool,
    pub config: Option<String>,
    pub format: OutputFormat,
    pub error_on_warnings: bool,
    pub no_cache: bool,
}

fn lint_or_fix_single(
    text: &str,
    loaded: &LoadedConfig,
    path: Option<&str>,
    apply: bool,
    unsafe_fixes: bool,
) -> FixRun {
    let rules = loaded
        .config
        .as_ref()
        .and_then(|c| c.lint.as_ref())
        .and_then(|l| l.rules.as_ref());
    let options = LintOptions { rules, path };

    if apply {
        return fix(text, options, unsafe_fixes);
    }
    let mut diagnostics = lint(text, options);
    sort_diagnostics(&mut diagnostics);
    FixRun {
        output: text.to_string(),
        fixed: 0,
        diagnostics,
    }
}

/// The file an `\input` or `\include` names. Files in `read` exist, without
/// asking the file system again.
fn resolve_include_target(
    root_dir: &Path,
    current_dir: &Path,
    target: &str,
    read: &HashMap<&Path, &ReadFile>,
) -> Option<PathBuf> {
    let is_file = |path: &Path| read.contains_key(path) || path.is_file();
    let candidates = |base: &Path| -> [PathBuf; 2] {
        let with_ext = if target.ends_with(".tex") || target.ends_with(".ltx") {
            base.join(target)
        } else {
            base.join(format!("{target}.tex"))
        };
        [with_ext, base.join(target)]
    };

    for candidate in candidates(root_dir) {
        let normalized = resolve_path(root_dir, &candidate);
        if is_file(&normalized) {
            return Some(normalized);
        }
    }
    if current_dir != root_dir {
        for candidate in candidates(current_dir) {
            let normalized = resolve_path(current_dir, &candidate);
            if is_file(&normalized) {
                return Some(normalized);
            }
        }
    }
    None
}

/// A file that was read, before it's known how it will be linted.
struct ReadFile {
    text: Arc<String>,
    stamp: Option<FileStamp>,
    /// Only for the cache, so zero without one.
    content_hash: [u8; 32],
    includes: Vec<IncludeDirective>,
}

struct LoadedFile {
    path: PathBuf,
    shown: String,
    text: Arc<String>,
    stamp: Option<FileStamp>,
    content_hash: [u8; 32],
    config: Arc<LoadedConfig>,
    /// `find_includes` of `text`, when already known: taken by the first
    /// splice, so a changed text is searched again.
    includes: Option<Vec<IncludeDirective>>,
}

/// An include tree, spliced into one buffer for a single parse.
struct SplicedTree {
    root_path: PathBuf,
    root_dir: PathBuf,
    files: Vec<LoadedFile>,
    path_to_idx: HashMap<PathBuf, usize>,
    combined: String,
    segments: Vec<SplicedSegment>,
}

struct SpliceBuilder<'a> {
    root_dir: &'a Path,
    cwd: &'a Path,
    read: &'a HashMap<&'a Path, &'a ReadFile>,
    explicit: &'a Option<Arc<LoadedConfig>>,
    finder: &'a mut ConfigFinder,
    files: &'a mut Vec<LoadedFile>,
    path_to_idx: &'a mut HashMap<PathBuf, usize>,
    stack: Vec<PathBuf>,
    combined: String,
    segments: Vec<SplicedSegment>,
}

impl SpliceBuilder<'_> {
    /// Builds a spliced buffer for `root_idx`, recursively expanding `\input` and `\include`.
    fn push_file(&mut self, file_idx: usize) {
        let cur_path = self.files[file_idx].path.clone();
        let cur_dir = cur_path.parent().unwrap_or(self.root_dir).to_path_buf();
        let cur_text = Arc::clone(&self.files[file_idx].text);
        let includes = self.files[file_idx]
            .includes
            .take()
            .unwrap_or_else(|| find_includes(&cur_text));

        if includes.is_empty() {
            let combined_from = self.combined.len();
            self.combined.push_str(&cur_text);
            let combined_to = self.combined.len();
            if combined_to > combined_from {
                self.segments.push(SplicedSegment {
                    file_index: file_idx,
                    combined_from,
                    combined_to,
                    file_offset: 0,
                });
            }
            return;
        }

        let mut cursor = 0usize;
        for inc in includes {
            // Emit text before the include directive.
            if inc.span.from > cursor {
                let slice = &cur_text[cursor..inc.span.from];
                let combined_from = self.combined.len();
                self.combined.push_str(slice);
                let combined_to = self.combined.len();
                self.segments.push(SplicedSegment {
                    file_index: file_idx,
                    combined_from,
                    combined_to,
                    file_offset: cursor,
                });
            }

            let resolved = resolve_include_target(self.root_dir, &cur_dir, &inc.target, self.read);
            if let Some(target_path) = resolved
                && !self.stack.contains(&target_path)
                && let Some(child_idx) = ensure_loaded(
                    &target_path,
                    self.read,
                    self.files,
                    self.path_to_idx,
                    self.cwd,
                    self.explicit,
                    self.finder,
                )
            {
                // Ensure a newline before and after included text so comments and
                // line-based suppressions don't bleed across file boundaries.
                if !self.combined.is_empty() && !self.combined.ends_with('\n') {
                    self.combined.push('\n');
                }
                self.stack.push(target_path);
                self.push_file(child_idx);
                self.stack.pop();
                if !self.combined.is_empty() && !self.combined.ends_with('\n') {
                    self.combined.push('\n');
                }
                cursor = inc.span.to;
            } else {
                // Keep the unresolved directive in place so normal lint rules still see it.
                let slice = &cur_text[inc.span.from..inc.span.to];
                let combined_from = self.combined.len();
                self.combined.push_str(slice);
                let combined_to = self.combined.len();
                self.segments.push(SplicedSegment {
                    file_index: file_idx,
                    combined_from,
                    combined_to,
                    file_offset: inc.span.from,
                });
                cursor = inc.span.to;
            }
        }

        if cursor < cur_text.len() {
            let slice = &cur_text[cursor..];
            let combined_from = self.combined.len();
            self.combined.push_str(slice);
            let combined_to = self.combined.len();
            self.segments.push(SplicedSegment {
                file_index: file_idx,
                combined_from,
                combined_to,
                file_offset: cursor,
            });
        }
    }
}

impl SplicedTree {
    fn lint(&self) -> Vec<Diagnostic> {
        run_spliced_pass(&self.combined, &self.segments, &self.files)
    }
}

/// The cache entry of an include tree's root, with the stamps of the files it
/// depends on. None without a cache.
fn cache_entry(
    cache: &FileCache<LintCacheEntry>,
    files: &[LoadedFile],
    diagnostics: &[Diagnostic],
) -> Option<LintCacheEntry> {
    let (root, deps) = files.split_first().filter(|_| cache.enabled())?;
    Some(LintCacheEntry {
        stamp: root.stamp?,
        content_hash: root.content_hash,
        config_hash: root.config.lint_hash,
        deps: deps
            .iter()
            .filter_map(|dep| {
                Some(DepStamp {
                    path: dep.path.to_string_lossy().into_owned(),
                    stamp: dep.stamp?,
                    content_hash: dep.content_hash,
                    config_hash: dep.config.lint_hash,
                })
            })
            .collect(),
        diagnostics: diagnostics
            .iter()
            .map(CachedDiagnostic::from_core)
            .collect(),
    })
}

fn ensure_loaded(
    path: &Path,
    read: &HashMap<&Path, &ReadFile>,
    files: &mut Vec<LoadedFile>,
    path_to_idx: &mut HashMap<PathBuf, usize>,
    cwd: &Path,
    explicit: &Option<Arc<LoadedConfig>>,
    finder: &mut ConfigFinder,
) -> Option<usize> {
    if let Some(&idx) = path_to_idx.get(path) {
        return Some(idx);
    }
    let (text, stamp, content_hash, includes) = match read.get(path) {
        Some(file) => (
            Arc::clone(&file.text),
            file.stamp,
            file.content_hash,
            Some(file.includes.clone()),
        ),
        None => {
            let text = fs::read_to_string(path).ok()?;
            let stamp = FileStamp::from_path(path);
            let content_hash = *blake3::hash(text.as_bytes()).as_bytes();
            (Arc::new(text), stamp, content_hash, None)
        }
    };
    let config = if let Some(exp) = explicit {
        Arc::clone(exp)
    } else {
        finder.find(path.parent().unwrap_or_else(|| Path::new(".")))
    };
    let idx = files.len();
    files.push(LoadedFile {
        path: path.to_path_buf(),
        shown: relative_display(cwd, path),
        text,
        stamp,
        content_hash,
        config,
        includes,
    });
    path_to_idx.insert(path.to_path_buf(), idx);
    Some(idx)
}

fn check_cache_hit(
    cache: &FileCache<LintCacheEntry>,
    key: &str,
    stamp: Option<FileStamp>,
    config_hash: [u8; 32],
    configs_by_path: &HashMap<String, [u8; 32]>,
) -> Option<(Vec<Diagnostic>, Vec<PathBuf>)> {
    let stamp = stamp?;
    let entry = cache.get(key)?;
    if entry.stamp != stamp || entry.config_hash != config_hash {
        return None;
    }
    let mut dep_paths = Vec::with_capacity(entry.deps.len());
    for dep in &entry.deps {
        let dep_path = PathBuf::from(&dep.path);
        let dep_stamp = FileStamp::from_path(&dep_path)?;
        if dep_stamp != dep.stamp {
            return None;
        }
        if let Some(&expected_cfg_hash) = configs_by_path.get(&dep.path)
            && expected_cfg_hash != dep.config_hash
        {
            return None;
        }
        dep_paths.push(dep_path);
    }
    let mut diagnostics = Vec::with_capacity(entry.diagnostics.len());
    for cached in &entry.diagnostics {
        diagnostics.push(cached.to_core()?);
    }
    Some((diagnostics, dep_paths))
}

fn warn_unknown_rules(io: &mut CliIO<'_>, warned: &mut HashSet<PathBuf>, loaded: &LoadedConfig) {
    let (Some(config), Some(path), Some(text)) = (&loaded.config, &loaded.path, &loaded.text)
    else {
        return;
    };
    if !warned.insert(path.clone()) {
        return;
    }
    let shown = relative_display(&io.cwd, path);
    for diagnostic in lint_config_diagnostics(text, config, Some(&shown)) {
        io.write_stderr(&format!("{}\n", format_diagnostic(&diagnostic)));
    }
}

/// Runs `texfolia lint` and returns its exit code.
pub fn run_lint(io: &mut CliIO<'_>, paths: &[String], options: &LintCommandOptions) -> i32 {
    let apply = options.fix || options.unsafe_fixes;
    let mut finder = ConfigFinder::new(io.cwd.clone());
    let explicit: Option<Arc<LoadedConfig>> = options.config.as_deref().map(|p| finder.load(p));
    let mut warned = HashSet::new();

    if options.stdin {
        if !paths.is_empty() {
            io.write_stderr("texfolia lint: --stdin doesn't take paths.\n");
            return LINT_EXIT_ERROR;
        }
        let loaded = explicit
            .clone()
            .unwrap_or_else(|| finder.find(&io.cwd.clone()));
        if report_invalid_configs(io, std::slice::from_ref(&loaded)) {
            return LINT_EXIT_ERROR;
        }
        warn_unknown_rules(io, &mut warned, &loaded);
        let input = match io.read_stdin() {
            Ok(text) => text,
            Err(err) => {
                io.write_stderr(&format!("<stdin>: {err}\n"));
                return LINT_EXIT_ERROR;
            }
        };
        let result = lint_or_fix_single(&input, &loaded, None, apply, options.unsafe_fixes);
        if apply {
            io.write_stdout(&result.output);
        }
        let report_text = format_report(
            options,
            &result.diagnostics,
            1,
            result.fixed,
            usize::from(result.fixed > 0),
            0,
        );
        if apply {
            io.write_stderr(&report_text);
        } else {
            io.write_stdout(&report_text);
        }
        return exit_code(&result.diagnostics, options);
    }

    let search_paths: Vec<String> = if paths.is_empty() {
        vec![".".to_string()]
    } else {
        paths.to_vec()
    };

    let mut errors = Vec::new();
    let files = collect_files(&io.cwd, &search_paths, LINT_EXTENSIONS, &mut errors);
    for err in &errors {
        io.write_stderr(&format!("{err}\n"));
    }

    let configs: Vec<Arc<LoadedConfig>> = files
        .iter()
        .map(|file| {
            if let Some(exp) = &explicit {
                Arc::clone(exp)
            } else {
                let dir = file.parent().unwrap_or_else(|| Path::new("."));
                finder.find(dir)
            }
        })
        .collect();
    if report_invalid_configs(io, &configs) {
        return LINT_EXIT_ERROR;
    }
    for loaded in &configs {
        warn_unknown_rules(io, &mut warned, loaded);
    }

    let mut cache = FileCache::<LintCacheEntry>::load(&io.cwd, !options.no_cache);
    let configs_by_path: HashMap<String, [u8; 32]> = files
        .iter()
        .zip(configs.iter())
        .map(|(f, c)| (f.to_string_lossy().into_owned(), c.lint_hash))
        .collect();

    // Phase 1: Check 1-stat cache hits for non-fix runs.
    let mut cached_results: Vec<Option<(Vec<Diagnostic>, Vec<PathBuf>)>> = vec![None; files.len()];
    let mut covered_by_cached_parent: HashSet<PathBuf> = HashSet::new();

    if !apply && cache.enabled() {
        for (idx, (file, loaded)) in files.iter().zip(configs.iter()).enumerate() {
            let key = file.to_string_lossy();
            let stamp = FileStamp::from_path(file);
            if let Some((diags, deps)) =
                check_cache_hit(&cache, &key, stamp, loaded.lint_hash, &configs_by_path)
            {
                for dep in &deps {
                    covered_by_cached_parent.insert(dep.clone());
                }
                cached_results[idx] = Some((diags, deps));
            }
        }
    }

    // Phase 2: Read cache-miss files in parallel and detect `\input`/`\include`.
    // A cached include tree already has the diagnostics of the files in it.
    let cwd = io.cwd.clone();
    let misses: Vec<usize> = (0..files.len())
        .filter(|&idx| {
            cached_results[idx].is_none() && !covered_by_cached_parent.contains(&files[idx])
        })
        .collect();
    let reads: Vec<Result<ReadFile, String>> = crate::parallel::map(&misses, |&idx| {
        let file = &files[idx];
        let text = fs::read_to_string(file).map_err(|err| err.to_string())?;
        Ok(ReadFile {
            stamp: FileStamp::from_path(file),
            content_hash: cache.content_hash(&text),
            includes: find_includes(&text),
            text: Arc::new(text),
        })
    });

    let mut failed = errors.len();
    let mut miss_texts: HashMap<usize, ReadFile> = HashMap::new();
    for (&idx, read) in misses.iter().zip(reads) {
        match read {
            Ok(file) => {
                miss_texts.insert(idx, file);
            }
            Err(error) => {
                failed += 1;
                let shown = relative_display(&cwd, &files[idx]);
                io.write_stderr(&format!("{shown}: {error}\n"));
            }
        }
    }
    let has_any_includes = miss_texts.values().any(|file| !file.includes.is_empty());
    // With fixes, a file may be written after it was read here, so the trees
    // it's in read it again.
    let read_by_path: HashMap<&Path, &ReadFile> = if apply {
        HashMap::new()
    } else {
        let files = miss_texts
            .iter()
            .map(|(&idx, file)| (files[idx].as_path(), file));
        files.collect()
    };

    // Phase 3: Handle include trees (files with `\input` / `\include`).
    let mut covered_by_include_tree: HashSet<PathBuf> = covered_by_cached_parent;
    let mut tree_diagnostics: Vec<Diagnostic> = Vec::new();
    let mut fixed = 0usize;
    let mut fixed_files = 0usize;
    // Without fixes, the trees to lint together with the standalone files.
    let mut pending_trees: Vec<SplicedTree> = Vec::new();

    if has_any_includes {
        // Identify every file that is included by another file so we start from roots.
        let mut include_roots: Vec<usize> = miss_texts
            .iter()
            .filter_map(|(&idx, file)| (!file.includes.is_empty()).then_some(idx))
            .collect();
        include_roots.sort_unstable();

        // Discover direct children of all include-containing files to skip non-root children.
        let mut child_paths: HashSet<PathBuf> = HashSet::new();
        for &idx in &include_roots {
            let root_path = &files[idx];
            let root_dir = root_path.parent().unwrap_or_else(|| Path::new("."));
            if let Some(file) = miss_texts.get(&idx) {
                for inc in &file.includes {
                    if let Some(target) =
                        resolve_include_target(root_dir, root_dir, &inc.target, &read_by_path)
                    {
                        child_paths.insert(target);
                    }
                }
            }
        }

        // Keep roots that are not themselves included by another root (if there's a cycle, keep all).
        let top_roots: Vec<usize> = include_roots
            .iter()
            .copied()
            .filter(|&idx| !child_paths.contains(&files[idx]))
            .collect();
        let roots_to_process = if top_roots.is_empty() {
            include_roots
        } else {
            top_roots
        };

        let mut roots = roots_to_process.into_iter().peekable();
        let mut invalid_config = false;
        while roots.peek().is_some() && !invalid_config {
            // Without fixes, build every tree, then run their spliced passes
            // (most of the work in a project) on all cores in phase 4. With
            // fixes, one tree at a time: two roots can include the same file,
            // and a tree's fixes are written before the next tree reads it.
            let batch = if apply { 1 } else { usize::MAX };
            let mut trees = Vec::new();
            for root_idx in roots.by_ref().take(batch) {
                let root_path = files[root_idx].clone();
                let root_dir = root_path
                    .parent()
                    .unwrap_or_else(|| Path::new("."))
                    .to_path_buf();
                let Some(root) = miss_texts.get(&root_idx) else {
                    continue;
                };

                let mut tree_files = vec![LoadedFile {
                    path: root_path.clone(),
                    shown: relative_display(&io.cwd, &root_path),
                    text: Arc::clone(&root.text),
                    stamp: root.stamp,
                    content_hash: root.content_hash,
                    config: Arc::clone(&configs[root_idx]),
                    includes: Some(root.includes.clone()),
                }];
                let mut path_to_idx = HashMap::new();
                path_to_idx.insert(root_path.clone(), 0);

                let mut builder = SpliceBuilder {
                    root_dir: &root_dir,
                    cwd: &io.cwd,
                    read: &read_by_path,
                    explicit: &explicit,
                    finder: &mut finder,
                    files: &mut tree_files,
                    path_to_idx: &mut path_to_idx,
                    stack: vec![root_path.clone()],
                    combined: String::new(),
                    segments: Vec::new(),
                };
                builder.push_file(0);
                let combined = builder.combined;
                let segments = builder.segments;

                // Validate configs of any newly discovered included files.
                let extra_configs: Vec<Arc<LoadedConfig>> = tree_files
                    .iter()
                    .skip(1)
                    .map(|f| Arc::clone(&f.config))
                    .collect();
                if report_invalid_configs(io, &extra_configs) {
                    invalid_config = true;
                    break;
                }
                for loaded in &extra_configs {
                    warn_unknown_rules(io, &mut warned, loaded);
                }

                // Mark all files in this tree as covered.
                for f in &tree_files {
                    covered_by_include_tree.insert(f.path.clone());
                }

                trees.push(SplicedTree {
                    root_path,
                    root_dir,
                    files: tree_files,
                    path_to_idx,
                    combined,
                    segments,
                });
            }

            if !apply {
                pending_trees = trees;
                break;
            }
            for tree in trees {
                let mut diags = tree.lint();
                let SplicedTree {
                    root_path,
                    root_dir,
                    files: mut tree_files,
                    mut path_to_idx,
                    ..
                } = tree;

                // Fix rounds if `--fix` / `--unsafe-fixes`.
                let mut modified_flags = vec![false; tree_files.len()];

                for _ in 0..10 {
                    let mut any_changed = false;
                    for (fi, tf) in tree_files.iter_mut().enumerate() {
                        let file_diags: Vec<Diagnostic> = diags
                            .iter()
                            .filter(|d| d.path.as_deref() == Some(tf.shown.as_str()))
                            .cloned()
                            .collect();
                        if file_diags.is_empty() {
                            continue;
                        }
                        let (next, applied) =
                            apply_fixes(&tf.text, &file_diags, options.unsafe_fixes);
                        if applied > 0 && next != *tf.text {
                            tf.text = Arc::new(next);
                            fixed += applied;
                            modified_flags[fi] = true;
                            any_changed = true;
                        }
                    }
                    if !any_changed {
                        break;
                    }
                    // Rebuild spliced buffer with updated texts.
                    let mut builder = SpliceBuilder {
                        root_dir: &root_dir,
                        cwd: &io.cwd,
                        read: &read_by_path,
                        explicit: &explicit,
                        finder: &mut finder,
                        files: &mut tree_files,
                        path_to_idx: &mut path_to_idx,
                        stack: vec![root_path.clone()],
                        combined: String::new(),
                        segments: Vec::new(),
                    };
                    builder.push_file(0);
                    let (combined, segments) = (builder.combined, builder.segments);
                    diags = run_spliced_pass(&combined, &segments, &tree_files);
                }

                for (fi, tf) in tree_files.iter_mut().enumerate() {
                    if modified_flags[fi] {
                        if let Err(err) = fs::write(&tf.path, tf.text.as_bytes()) {
                            failed += 1;
                            io.write_stderr(&format!("{}: {err}\n", tf.shown));
                        } else {
                            fixed_files += 1;
                            tf.stamp = FileStamp::from_path(&tf.path);
                            tf.content_hash = *blake3::hash(tf.text.as_bytes()).as_bytes();
                        }
                    }
                }

                if let Some(entry) = cache_entry(&cache, &tree_files, &diags) {
                    cache.put(root_path.to_string_lossy().into_owned(), entry);
                }
                tree_diagnostics.extend(diags);
            }
        }
        if invalid_config {
            return LINT_EXIT_ERROR;
        }
    }

    // Phase 4: Lint standalone files (one parse per file) and the include trees
    // on all cores.
    #[derive(Default)]
    struct Outcome {
        diagnostics: Vec<Diagnostic>,
        fixed: usize,
        fixed_file: bool,
        error: Option<(String, String)>,
        cache_update: Option<(String, LintCacheEntry)>,
    }

    enum Job<'a> {
        Standalone(usize, &'a ReadFile),
        Tree(&'a SplicedTree),
    }

    let standalone = |idx: &usize| !covered_by_include_tree.contains(&files[*idx]);
    let mut jobs: Vec<Job> = (0..files.len())
        .filter(standalone)
        .filter_map(|idx| Some(Job::Standalone(idx, miss_texts.get(&idx)?)))
        .collect();
    jobs.extend(pending_trees.iter().map(Job::Tree));

    let size = |job: &Job| match job {
        Job::Standalone(_, file) => file.text.len(),
        Job::Tree(tree) => tree.combined.len(),
    };
    let outcomes: Vec<Outcome> = crate::parallel::map_largest_first(&jobs, size, |job| {
        let (idx, read) = match job {
            Job::Standalone(idx, read) => (*idx, *read),
            Job::Tree(tree) => {
                let diagnostics = tree.lint();
                let entry = cache_entry(&cache, &tree.files, &diagnostics);
                let key = tree.root_path.to_string_lossy().into_owned();
                return Outcome {
                    cache_update: entry.map(|entry| (key, entry)),
                    diagnostics,
                    ..Outcome::default()
                };
            }
        };
        let file = &files[idx];
        let shown = relative_display(&cwd, file);
        let loaded = &configs[idx];
        let ReadFile {
            text,
            stamp,
            content_hash,
            ..
        } = read;
        let key = file.to_string_lossy().into_owned();

        // Second-level content hash cache hit (mtime touched but content unchanged).
        if !apply
            && let Some(entry) = cache.get(&key)
            && entry.content_hash == *content_hash
            && entry.config_hash == loaded.lint_hash
            && entry.deps.is_empty()
            && let Some(diags) = entry
                .diagnostics
                .iter()
                .map(CachedDiagnostic::to_core)
                .collect::<Option<Vec<_>>>()
        {
            let update = stamp.map(|s| {
                (
                    key,
                    LintCacheEntry {
                        stamp: s,
                        content_hash: *content_hash,
                        config_hash: loaded.lint_hash,
                        deps: Vec::new(),
                        diagnostics: entry.diagnostics.clone(),
                    },
                )
            });
            return Outcome {
                diagnostics: diags,
                fixed: 0,
                fixed_file: false,
                error: None,
                cache_update: update,
            };
        }

        let result = lint_or_fix_single(text, loaded, Some(&shown), apply, options.unsafe_fixes);
        let mut wrote = false;
        let mut final_stamp = *stamp;
        let mut final_hash = *content_hash;

        if apply && result.output != **text {
            if let Err(err) = fs::write(file, &result.output) {
                return Outcome {
                    diagnostics: Vec::new(),
                    fixed: 0,
                    fixed_file: false,
                    error: Some((shown, err.to_string())),
                    cache_update: None,
                };
            }
            wrote = true;
            final_stamp = FileStamp::from_path(file);
            final_hash = cache.content_hash(&result.output);
        }

        let update = final_stamp.filter(|_| cache.enabled()).map(|s| {
            (
                key,
                LintCacheEntry {
                    stamp: s,
                    content_hash: final_hash,
                    config_hash: loaded.lint_hash,
                    deps: Vec::new(),
                    diagnostics: result
                        .diagnostics
                        .iter()
                        .map(CachedDiagnostic::from_core)
                        .collect(),
                },
            )
        });

        Outcome {
            diagnostics: result.diagnostics,
            fixed: result.fixed,
            fixed_file: wrote,
            error: None,
            cache_update: update,
        }
    });

    let mut by_file: Vec<Option<Vec<Diagnostic>>> = cached_results
        .into_iter()
        .enumerate()
        .map(|(idx, cached)| cached.filter(|_| standalone(&idx)).map(|(found, _)| found))
        .collect();
    for (job, outcome) in jobs.iter().zip(outcomes) {
        if let Some((shown, error)) = outcome.error {
            failed += 1;
            io.write_stderr(&format!("{shown}: {error}\n"));
            continue;
        }
        fixed += outcome.fixed;
        if outcome.fixed_file {
            fixed_files += 1;
        }
        match job {
            Job::Standalone(idx, _) => by_file[*idx] = Some(outcome.diagnostics),
            Job::Tree(_) => tree_diagnostics.extend(outcome.diagnostics),
        }
        if let Some((key, entry)) = outcome.cache_update {
            cache.put(key, entry);
        }
    }

    let mut all_diagnostics: Vec<Diagnostic> = by_file.into_iter().flatten().flatten().collect();
    all_diagnostics.extend(tree_diagnostics);

    // Stable deterministic ordering across files and within files, deduplicating
    // diagnostics if two include roots happened to include the same shared file.
    if has_any_includes || !covered_by_include_tree.is_empty() {
        all_diagnostics.sort_by(|a, b| {
            a.path
                .cmp(&b.path)
                .then_with(|| a.location.line.cmp(&b.location.line))
                .then_with(|| {
                    a.location
                        .column
                        .unwrap_or(0)
                        .cmp(&b.location.column.unwrap_or(0))
                })
                .then_with(|| a.code.cmp(b.code))
                .then_with(|| a.message.cmp(&b.message))
        });
        all_diagnostics.dedup_by(|a, b| {
            a.path == b.path
                && a.location == b.location
                && a.code == b.code
                && a.message == b.message
        });
    }

    cache.save();

    let report_text = format_report(
        options,
        &all_diagnostics,
        files.len(),
        fixed,
        fixed_files,
        failed,
    );
    io.write_stdout(&report_text);

    if failed > 0 {
        LINT_EXIT_ERROR
    } else {
        exit_code(&all_diagnostics, options)
    }
}

fn run_spliced_pass(
    combined: &str,
    segments: &[SplicedSegment],
    tree_files: &[LoadedFile],
) -> Vec<Diagnostic> {
    let spliced_files: Vec<SplicedFile<'_>> = tree_files
        .iter()
        .map(|f| SplicedFile {
            text: &f.text,
            path: Some(f.shown.as_str()),
            rules: f
                .config
                .config
                .as_ref()
                .and_then(|c| c.lint.as_ref())
                .and_then(|l| l.rules.as_ref()),
        })
        .collect();
    lint_spliced(combined, segments, &spliced_files)
}

fn exit_code(diagnostics: &[Diagnostic], options: &LintCommandOptions) -> i32 {
    let failing = diagnostics.iter().any(|d| {
        d.severity == RuleLevel::Error
            || (options.error_on_warnings && d.severity == RuleLevel::Warning)
    });
    if failing {
        LINT_EXIT_PROBLEMS
    } else {
        LINT_EXIT_OK
    }
}

fn count(n: usize, noun: &str) -> String {
    format!("{n} {noun}{}", if n == 1 { "" } else { "s" })
}

fn format_report(
    options: &LintCommandOptions,
    diagnostics: &[Diagnostic],
    files: usize,
    fixed: usize,
    fixed_files: usize,
    failed: usize,
) -> String {
    if options.format == OutputFormat::Json {
        let json = serde_json::to_string_pretty(diagnostics).unwrap_or_else(|_| "[]".to_string());
        return format!("{json}\n");
    }

    let mut out = String::new();
    for diagnostic in diagnostics {
        out.push_str(&format_diagnostic(diagnostic));
        out.push('\n');
    }

    let mut lines = Vec::new();
    if fixed > 0 {
        lines.push(format!(
            "Fixed {} in {}.",
            count(fixed, "problem"),
            count(fixed_files, "file")
        ));
    }

    let checked = count(files.saturating_sub(failed), "file");
    if diagnostics.is_empty() {
        lines.push(format!("No problems found in {checked}."));
    } else {
        let errors = diagnostics
            .iter()
            .filter(|d| d.severity == RuleLevel::Error)
            .count();
        let warnings = diagnostics
            .iter()
            .filter(|d| d.severity == RuleLevel::Warning)
            .count();
        let others = diagnostics.len() - errors - warnings;
        let mut kinds = Vec::new();
        if errors > 0 {
            kinds.push(count(errors, "error"));
        }
        if warnings > 0 {
            kinds.push(count(warnings, "warning"));
        }
        if others > 0 {
            kinds.push(count(others, "note"));
        }
        lines.push(format!(
            "Found {} ({}) in {checked}.",
            count(diagnostics.len(), "problem"),
            kinds.join(", ")
        ));

        let safe = diagnostics
            .iter()
            .filter(|d| d.fixes.iter().any(|f| f.safe))
            .count();
        let unsafe_count = diagnostics
            .iter()
            .filter(|d| !d.fixes.is_empty() && !d.fixes.iter().any(|f| f.safe))
            .count();
        let mut hints = Vec::new();
        if safe > 0 {
            hints.push(format!("{safe} fixable with --fix"));
        }
        if unsafe_count > 0 && !options.unsafe_fixes {
            hints.push(format!(
                "{unsafe_count} {}with --unsafe-fixes",
                if safe > 0 { "more " } else { "" }
            ));
        }
        if !hints.is_empty() {
            lines.push(format!("{}.", hints.join(", ")));
        }
    }

    out.push_str(&lines.join("\n"));
    out.push('\n');
    out
}
