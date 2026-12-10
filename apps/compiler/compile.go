package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/texfolia/texfolia/apps/compiler/internal/latexlog"
)

const (
	// The log a build returns and the app keeps. Beyond it, the head and the tail
	// stay, and the app links to the whole log, which is saved with the build. The
	// Raw TeX log panel renders this much in under 100 ms.
	maxLogBytes = 512 * 1024
	// The most of TeX's own log and of latexmk's output the parser reads. Real logs
	// are far smaller (a 527-page thesis with errors is 350 KB); the limits keep a
	// runaway document from filling the service's memory before its timeout.
	maxTranscriptBytes = 32 * 1024 * 1024
	maxConsoleBytes    = 4 * 1024 * 1024
	maxPDFBytes        = 20 * 1024 * 1024
	// The most diagnostics a build returns. Errors come first, then warnings,
	// then info; the rest are counted. A project with more has other things to
	// look at, and a response, a job and a socket message carry them all.
	maxDiagnostics = 1000
	// And the most JSON they take, with the most of one message and its source
	// context. Real ones are a line or two; a message TeX wrapped at 10,000
	// columns could be hundreds of KiB.
	maxDiagnosticBytes = 512 * 1024
	maxDiagnosticField = 2 * 1024
)

// The engines a project may choose, by their wire names, and the latexmk mode
// that runs each.
var engines = map[string]string{
	"pdflatex": "-pdf",
	"xelatex":  "-pdfxe",
	"lualatex": "-pdflua",
}

type limitedLog struct {
	data []byte
	max  int
}

func (l *limitedLog) Write(p []byte) (int, error) {
	n := len(p)
	l.data = append(l.data, p[:min(len(p), l.max-len(l.data))]...)
	return n, nil
}

// result is a finished compile. Every read goes through source, which TeX can
// no longer change and cannot point outside of.
type result struct {
	pdf              *os.File
	pdfName          string
	engine           string
	passMode         string
	needsConvergence bool
	bibDigest        string
	prevBibDigest    string
	buildLog
	console   []string
	source    *os.Root
	artifacts []string
	builtFmt  *builtPreambleFmt
	fmtBuild  *fmtBuild
	// inspect fills in the log and convergence. It must run, and
	// succeed, before anything else reads them.
	inspect func() error
}

// buildLog is what a build's log says: the log itself, cut to the size the
// app keeps, and the diagnostics parsed from the whole of it.
type buildLog struct {
	log         string
	diagnostics []latexlog.Diagnostic
	// What the limit left out, counted by kind.
	omitted map[string]int
}

func (r *result) close() {
	r.fmtBuild.wait()
	_ = r.pdf.Close()
	_ = r.source.Close()
}

// transcript reads TeX's log, or at most maxTranscriptBytes of it.
func transcript(root *os.Root, name string) (string, error) {
	file, err := openRegular(root, name)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxTranscriptBytes))
	return string(data), err
}

// cutLog keeps the head and the tail of a log longer than max, whole
// characters of each, with a marker between them.
func cutLog(log string, max int) string {
	if len(log) <= max {
		return log
	}
	head, tail := max/2, max/2
	for head > 0 && !utf8.RuneStart(log[head]) {
		head--
	}
	for tail > 0 && !utf8.RuneStart(log[len(log)-tail]) {
		tail--
	}
	return log[:head] + "\n…\n" + log[len(log)-tail:]
}

// parseLog turns what TeX, latexmk, BibTeX and Biber wrote into the build's
// log and diagnostics. The parser reads all of it, but the log is cut to what
// the app keeps, so the first diagnostics no longer have to be in its head.
// Files are named as the project does: the files that TeX opens in the
// project's folder are the project's, and anything else, such as installed
// packages, has no path.
func parseLog(parts []string, p project) (buildLog, time.Duration) {
	var kept []string
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			kept = append(kept, part)
		}
	}
	full := strings.ToValidUTF8(strings.Join(kept, "\n"), "�")
	started := time.Now()
	paths := make([]string, 0, len(p.files))
	for name := range p.files {
		paths = append(paths, name)
	}
	diagnostics := latexlog.Parse(full, latexlog.Options{
		Resolve:  latexlog.NewResolver(paths, p.mainFile),
		MainFile: p.mainFile,
		Hints:    true,
	})
	elapsed := time.Since(started)
	latexlog.Shorten(diagnostics, maxDiagnosticField)
	diagnostics, omitted := latexlog.Limit(diagnostics, maxDiagnostics, maxDiagnosticBytes)
	return buildLog{log: cutLog(full, maxLogBytes), diagnostics: diagnostics, omitted: omitted}, elapsed
}

// openRegular opens a file TeX wrote, refusing anything but a regular file.
func openRegular(root *os.Root, name string) (*os.File, error) {
	info, err := root.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("TeX produced a non-regular output file")
	}
	return root.Open(name)
}

func (s *slot) canReuseWorkspace(p project) bool {
	return !p.clean && s.workspaceEngine != "" && s.workspaceEngine == p.engine && s.cacheEngine == p.engine
}

// mkdirOwned creates any missing directories under base for slash-separated rel,
// verifying with Lstat so symlinks left by a prior run are never followed.
func (s *slot) mkdirOwned(base, rel string) error {
	if rel == "" || rel == "." {
		return nil
	}
	cur := base
	for _, part := range strings.Split(rel, "/") {
		if part == "" || part == "." {
			continue
		}
		cur = filepath.Join(cur, part)
		info, err := os.Lstat(cur)
		if err == nil {
			if !info.IsDir() {
				return errors.New("workspace path is not a directory")
			}
			continue
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		if err := os.Mkdir(cur, 0700); err != nil {
			return err
		}
		if err := s.box.own(cur); err != nil {
			return err
		}
	}
	return nil
}

// pruneEmptyParents removes empty directories between removed and stop (exclusive).
func pruneEmptyParents(removed, stop string) {
	dir := filepath.Dir(removed)
	for dir != stop && dir != "." && dir != string(filepath.Separator) && strings.HasPrefix(dir, stop+string(filepath.Separator)) {
		if err := os.Remove(dir); err != nil {
			return
		}
		dir = filepath.Dir(dir)
	}
}

func outSubdirs(p project) []string {
	mainDir := path.Dir(p.mainFile)
	seen := make(map[string]bool)
	var dirs []string
	for name := range p.files {
		dir := path.Dir(name)
		if mainDir != "." {
			if !strings.HasPrefix(dir+"/", mainDir+"/") {
				continue
			}
			dir = strings.TrimPrefix(strings.TrimPrefix(dir, mainDir), "/")
		}
		if dir == "." || dir == "" || seen[dir] {
			continue
		}
		seen[dir] = true
		dirs = append(dirs, dir)
	}
	return dirs
}

// prepare lays out the project for TeX: on warm affinity hits it diffs source
// hard-links in place and keeps out/ intact; otherwise it rebuilds the run
// directory from scratch.
func (s *slot) prepare(p project) error {
	if s.canReuseWorkspace(p) {
		if err := s.prepareWarm(p); err == nil {
			return nil
		}
		s.resetWorkspace()
	}
	return s.prepareFull(p)
}

func (s *slot) prepareWarm(p project) error {
	tmpDir := filepath.Join(s.runDir(), "tmp")
	if err := os.RemoveAll(tmpDir); err != nil {
		return err
	}
	if err := s.box.mkdir(tmpDir); err != nil {
		return err
	}
	// Remove non-cacheable outputs from the previous run so a build that fails
	// early never sees a stale log, PDF, SyncTeX, or XDV file.
	outDir := filepath.Join(s.source(), "out")
	if s.workspaceStaleOut {
		if err := s.restoreOut(outDir, p.cache); err != nil {
			return err
		}
	}
	for _, rel := range s.workspaceCleanOut {
		if err := os.Remove(filepath.Join(outDir, filepath.FromSlash(rel))); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	// Remove deleted source files and prune empty parent directories.
	for name := range s.workspaceFiles {
		if _, kept := p.files[name]; kept {
			continue
		}
		target := filepath.Join(s.source(), filepath.FromSlash(name))
		if err := os.Remove(target); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		pruneEmptyParents(target, s.source())
	}
	// Update changed or added source hard-links; verify unchanged ones are intact.
	for name, blobPath := range p.files {
		target := filepath.Join(s.source(), filepath.FromSlash(name))
		if prevBlob, existed := s.workspaceFiles[name]; existed && prevBlob == blobPath {
			targetInfo, err := os.Lstat(target)
			if err != nil {
				return err
			}
			blobInfo, err := os.Stat(blobPath)
			if err != nil {
				return err
			}
			if os.SameFile(targetInfo, blobInfo) {
				continue
			}
			// The sandbox replaced or unlinked a source file; rebuild cleanly.
			return errors.New("warm source link was modified")
		}
		if err := s.mkdirOwned(s.source(), path.Dir(name)); err != nil {
			return err
		}
		if err := os.Remove(target); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		if err := os.Link(blobPath, target); err != nil {
			return err
		}
	}
	if s.workspaceOutDirs == nil {
		s.workspaceOutDirs = make(map[string]bool)
	}
	for _, dir := range outSubdirs(p) {
		if s.workspaceOutDirs[dir] {
			continue
		}
		if err := s.mkdirOwned(outDir, dir); err != nil {
			return err
		}
		s.workspaceOutDirs[dir] = true
	}
	return nil
}

// restoreOut replaces out/ with the cache, as a full rebuild would lay it out,
// after a failed build left it half-written.
func (s *slot) restoreOut(outDir string, cache map[string][]byte) error {
	if err := os.RemoveAll(outDir); err != nil {
		return err
	}
	if err := s.box.mkdir(outDir); err != nil {
		return err
	}
	s.workspaceOutDirs, s.workspaceCleanOut, s.workspaceStaleOut = nil, nil, false
	for name, content := range cache {
		if isCacheMeta(name) {
			continue
		}
		if err := s.mkdirOwned(outDir, path.Dir(name)); err != nil {
			return err
		}
		target := filepath.Join(outDir, filepath.FromSlash(name))
		if err := os.WriteFile(target, content, 0600); err != nil {
			return err
		}
		if err := s.box.own(target); err != nil {
			return err
		}
	}
	return nil
}

func (s *slot) prepareFull(p project) error {
	if err := os.RemoveAll(s.runDir()); err != nil {
		return err
	}
	if err := serviceDir(s.runDir(), s.box != nil); err != nil {
		return err
	}
	for _, dir := range []string{s.source(), filepath.Join(s.source(), "out"), filepath.Join(s.runDir(), "tmp")} {
		if err := s.box.mkdir(dir); err != nil {
			return err
		}
	}
	for name, content := range p.cache {
		if isCacheMeta(name) {
			continue
		}
		target := filepath.Join(s.source(), "out", name)
		if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return err
		}
		if err := os.WriteFile(target, content, 0600); err != nil {
			return err
		}
	}
	for name, blob := range p.files {
		target := filepath.Join(s.source(), name)
		if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return err
		}
		if err := os.Link(blob, target); err != nil {
			return err
		}
	}
	// \include{chapters/one} writes chapters/one.aux into the output directory,
	// and TeX can't create folders. So out/ mirrors every source folder below
	// the main file's, which is where TeX resolves those names from.
	outDirs := make(map[string]bool)
	for _, dir := range outSubdirs(p) {
		if err := os.MkdirAll(filepath.Join(s.source(), "out", filepath.FromSlash(dir)), 0700); err != nil {
			return err
		}
		outDirs[dir] = true
	}
	s.workspaceOutDirs = outDirs
	// The links stay the service's: the walk changes only what it created.
	return filepath.WalkDir(s.source(), func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		relative, err := filepath.Rel(s.source(), name)
		if err != nil {
			return err
		}
		if _, linked := p.files[filepath.ToSlash(relative)]; linked {
			return nil
		}
		return s.box.own(name)
	})
}

func (s *slot) compile(ctx context.Context, p project, timeout time.Duration, timing *engineTiming) (_ *result, err error) {
	prepStart := time.Now()
	defer func() {
		if timing.InputPrepMs == nil {
			timing.InputPrepMs = elapsedMs(prepStart)
		}
	}()
	if err = s.prepare(p); err != nil {
		return nil, err
	}
	if p.awaitPreamble != nil {
		p.preamble = p.awaitPreamble()
	}
	// Invalidate warm workspace reuse until this compile succeeds and its
	// outputs pass validation, so failed or timed-out runs always rebuild cleanly.
	s.workspaceEngine = ""
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	output := filepath.Join(s.source(), "out")
	fastPass := p.fast && hasAuxCache(p.cache)
	if fastPass {
		timing.PassMode = "fast"
	} else {
		timing.PassMode = "full"
	}

	pf, deferredFmt := s.preparePreambleFmt(ctx, p, fastPass, timeout, timing)
	restoredMain := true
	var restoreMainFn func()
	restoreMain := func() {
		if !restoredMain {
			restoredMain = true
			restoreMainFn()
		}
	}
	if pf != nil {
		if fn, writeErr := s.writeStrippedMain(p, pf); writeErr == nil {
			restoreMainFn = fn
			restoredMain = false
			defer restoreMain()
		} else {
			pf = nil
		}
	}

	// TeX runs where the main file is, as it resolves inputs from there.
	dir := filepath.Join(s.source(), filepath.FromSlash(path.Dir(p.mainFile)))
	// latexmk names an output directory below the working one relatively, and
	// pdfTeX derives the PDF's /ID from that name. The fast pass names it the
	// same way, so with SOURCE_DATE_EPOCH a convergence pass that changes
	// nothing makes the same bytes as the preview, on any slot.
	fastOutput := output
	if relative, err := filepath.Rel(dir, output); err == nil && filepath.IsLocal(relative) {
		fastOutput = relative
	}
	buildCmd := func(fmtHash, fmtDir string) *exec.Cmd {
		var cmd *exec.Cmd
		if fastPass {
			args := []string{"-interaction=nonstopmode", "-file-line-error", "-synctex=1", "-no-shell-escape"}
			if fmtHash != "" {
				args = append(args, "-fmt="+fmtHash)
			}
			args = append(args, "-output-directory="+fastOutput, "./"+path.Base(p.mainFile))
			cmd = limitedCommand(ctx, s.box, p.engine, args...)
		} else {
			args := []string{"-norc", engines[p.engine], "-silent", "-interaction=nonstopmode", "-file-line-error", "-synctex=1", "-no-shell-escape"}
			if fmtHash != "" {
				args = append(args, "-latexoption=-fmt="+fmtHash)
			}
			args = append(args, "-outdir="+output, "./"+path.Base(p.mainFile))
			cmd = limitedCommand(ctx, s.box, "latexmk", args...)
		}
		cmd.Dir = dir
		cmd.Env = texEnvironment(s.home(), filepath.Join(s.runDir(), "tmp"), fmtDir)
		if p.sourceDateEpoch > 0 {
			cmd.Env = append(cmd.Env, "SOURCE_DATE_EPOCH="+strconv.FormatInt(p.sourceDateEpoch, 10))
		}
		return cmd
	}

	var fmtHash, fmtDir string
	if pf != nil {
		fmtHash, fmtDir = pf.hash, pf.fmtDir
	}
	cmd := buildCmd(fmtHash, fmtDir)
	stdout, stderr := &limitedLog{max: maxConsoleBytes}, &limitedLog{max: maxConsoleBytes}
	cmd.Stdout, cmd.Stderr = stdout, stderr
	timing.InputPrepMs = elapsedMs(prepStart)
	compileStart := time.Now()
	runErr := runLimited(cmd, s.box)
	// If TeX rejected the cached .fmt binary itself, drop it and transparently
	// retry with standard compilation so the user never sees a format failure.
	if pf != nil && runErr != nil && ctx.Err() == nil {
		name := strings.TrimSuffix(path.Base(p.mainFile), ".tex")
		var quickLog string
		if root, openErr := os.OpenRoot(s.source()); openErr == nil {
			quickLog, _ = transcript(root, "out/"+name+".log")
			_ = root.Close()
		}
		if isFormatError(string(stdout.data), string(stderr.data), quickLog) {
			// A format TeX rejects once is rejected again, from R2 too.
			key := fmtKey(p.engine, pf.hash)
			p.fmt.drop(key)
			p.fmt.markFailed(key)
			timing.PreambleStatus = "failed"
			restoreMain()
			pf = nil
			miss := false
			timing.PreambleCacheHit = &miss
			stdout, stderr = &limitedLog{max: maxConsoleBytes}, &limitedLog{max: maxConsoleBytes}
			cmd = buildCmd("", "")
			cmd.Stdout, cmd.Stderr = stdout, stderr
			compileStart = time.Now()
			runErr = runLimited(cmd, s.box)
		}
	}
	timing.CompileMs = elapsedMs(compileStart)
	restoreMain()
	outputStart := time.Now()
	defer func() { timing.OutputMs = elapsedMs(outputStart) }()
	source, err := os.OpenRoot(s.source())
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			_ = source.Close()
		}
	}()
	name := strings.TrimSuffix(path.Base(p.mainFile), ".tex")
	logName := "out/" + name + ".log"
	consoles := []string{string(stdout.data), string(stderr.data)}
	if ctx.Err() != nil || runErr != nil {
		texLog, err := transcript(source, logName)
		if err != nil {
			return nil, err
		}
		var built buildLog
		var rawLog []string
		if p.inline {
			rawLog = append(consoles, texLog)
		} else {
			var parsed time.Duration
			built, parsed = parseLog(append(consoles, texLog), p)
			timing.LogParseMs = ms(parsed)
		}
		failureLog := func() *logArtifact {
			if p.inline {
				return nil
			}
			file, readErr := openRegular(source, logName)
			if readErr != nil {
				return nil
			}
			defer file.Close()
			raw, readErr := io.ReadAll(io.LimitReader(file, maxArtifactBytes+1))
			if readErr != nil || len(raw) > maxArtifactBytes {
				return nil
			}
			return &logArtifact{path: name + ".log", content: raw}
		}
		if ctx.Err() != nil {
			return nil, &httpError{status: 408, message: "Compilation timed out", buildLog: built, logFile: failureLog(), rawLog: rawLog}
		}
		var exit *exec.ExitError
		if errors.As(runErr, &exit) && exit.ExitCode() != limiterFailed {
			// A document error leaves the sources as they were, so the next
			// compile keeps their links. Its out/ is half-written, though, and
			// goes back to the last good build's cache.
			s.keepWorkspace(p, nil, true)
			code := exit.ExitCode()
			return nil, &httpError{status: 422, message: "LaTeX compilation failed", buildLog: built, logFile: failureLog(), rawLog: rawLog, exitCode: &code}
		}
		return nil, runErr
	}
	pdf, err := openRegular(source, "out/"+name+".pdf")
	if err != nil {
		return nil, err
	}
	stat, err := pdf.Stat()
	if err != nil || stat.Size() > maxPDFBytes {
		_ = pdf.Close()
		if err != nil {
			return nil, err
		}
		return nil, &httpError{status: 413, message: "PDF exceeds 20 MiB"}
	}
	if p.inline {
		return &result{pdf: pdf, pdfName: name + ".pdf", source: source, console: consoles}, nil
	}
	// Listing the outputs is only stat calls, and a limit it finds is still a
	// clean error before the response starts.
	artifacts, cleanOut, err := listOutputs(source)
	if err != nil {
		_ = pdf.Close()
		return nil, err
	}
	var builtFmt *builtPreambleFmt
	if pf != nil {
		builtFmt = pf.built
	}
	r := &result{
		pdf:           pdf,
		pdfName:       name + ".pdf",
		engine:        p.engine,
		passMode:      timing.PassMode,
		bibDigest:     p.bibDigest,
		prevBibDigest: string(p.cache[cacheBibDigestEntry]),
		source:        source,
		artifacts:     artifacts,
		builtFmt:      builtFmt,
	}
	if deferredFmt != nil {
		r.fmtBuild = s.buildPreambleFmtLater(p, deferredFmt)
	}
	// The PDF can stream now. The log is read while it does.
	r.inspect = func() error {
		return s.inspect(r, p, fastPass, consoles, cleanOut, outputStart, timing)
	}
	return r, nil
}

// listOutputs lists what TeX left in out/ to save, and what the next compile
// must remove because the cache never keeps it.
func listOutputs(source *os.Root) (artifacts, cleanOut []string, err error) {
	artifacts = []string{}
	var artifactBytes int64
	err = fs.WalkDir(source.FS(), "out", func(name string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		if !entry.Type().IsRegular() {
			return errors.New("TeX produced a non-regular output file")
		}
		relative := strings.TrimPrefix(name, "out/")
		if !validPath(relative) {
			return errors.New("TeX produced an invalid output path")
		}
		// XeLaTeX's intermediate output is of no use to anyone.
		if strings.HasSuffix(relative, ".xdv") {
			cleanOut = append(cleanOut, relative)
			return nil
		}
		if !cacheable(relative) {
			cleanOut = append(cleanOut, relative)
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		artifactBytes += info.Size()
		if artifactBytes > maxArtifactBytes {
			return &httpError{status: 413, message: "Build output exceeds 32 MiB"}
		}
		artifacts = append(artifacts, relative)
		return nil
	})
	return artifacts, cleanOut, err
}

// inspect reads the log of a successful build and its diagnostics, and
// whether a fast pass needs another. It runs while the PDF streams, and the
// slot is not ready for the next compile until it has.
func (s *slot) inspect(r *result, p project, fastPass bool, consoles, cleanOut []string, outputStart time.Time, timing *engineTiming) error {
	defer func() { timing.OutputMs = elapsedMs(outputStart) }()
	name := strings.TrimSuffix(r.pdfName, ".pdf")
	texLog, err := transcript(r.source, "out/"+name+".log")
	if err != nil {
		return err
	}
	built, parsed := parseLog(append(consoles, texLog), p)
	timing.LogParseMs = ms(parsed)
	if fastPass {
		r.needsConvergence = detectNeedsConvergence(p.cache, r.source, r.artifacts, p.bibDigest, texLog)
		timing.NeedsConvergence = r.needsConvergence
	}
	r.buildLog = built
	s.keepWorkspace(p, cleanOut, false)
	return nil
}

// keepWorkspace lets the next compile of this engine reuse the run directory.
// staleOut means out/ no longer matches the cache and is rebuilt from it.
func (s *slot) keepWorkspace(p project, cleanOut []string, staleOut bool) {
	s.workspaceEngine = p.engine
	s.workspaceFiles = maps.Clone(p.files)
	s.workspaceCleanOut = cleanOut
	s.workspaceStaleOut = staleOut
}

// isConvergenceAux reports whether a generated output file carries cross-reference,
// citation, bibliography, TOC, or index state that requires a follow-up pass when changed.
func isConvergenceAux(path string) bool {
	lower := strings.ToLower(path)
	for _, suffix := range []string{".aux", ".bcf", ".bbl", ".toc", ".lof", ".lot", ".out", ".nav", ".idx", ".glo", ".acn"} {
		if strings.HasSuffix(lower, suffix) {
			return true
		}
	}
	return false
}

// logIndicatesRerun checks TeX's log for standard warnings that another pass
// (or biber/bibtex) is needed to converge references, citations, or layouts.
func logIndicatesRerun(texLog string) bool {
	if texLog == "" {
		return false
	}
	for _, marker := range []string{
		"Label(s) may have changed",
		"Rerun to get",
		"Please (re)run Biber",
		"Please (re)run BibTeX",
		"Please rerun BibTeX",
		"There were undefined references",
		"There were undefined citations",
		"Table widths have changed",
		"Rerun LaTeX",
	} {
		if strings.Contains(texLog, marker) {
			return true
		}
	}
	return false
}

// detectNeedsConvergence compares the pre-pass cache and bibliography digest
// against the post-pass outputs and TeX log to decide whether a background full
// latexmk convergence pass is needed.
func detectNeedsConvergence(prevCache map[string][]byte, source *os.Root, artifacts []string, currentBibDigest, texLog string) bool {
	if len(prevCache[cacheUnconvergedEntry]) > 0 {
		return true
	}
	if string(prevCache[cacheBibDigestEntry]) != currentBibDigest {
		return true
	}
	if logIndicatesRerun(texLog) {
		return true
	}
	seen := make(map[string]bool)
	for _, artifact := range artifacts {
		if !isConvergenceAux(artifact) {
			continue
		}
		seen[artifact] = true
		prev, existed := prevCache[artifact]
		if !existed {
			return true
		}
		next, err := source.ReadFile("out/" + artifact)
		if err != nil || !bytes.Equal(prev, next) {
			return true
		}
	}
	for name := range prevCache {
		if isConvergenceAux(name) && !seen[name] {
			return true
		}
	}
	return false
}

// texEnvironment is all TeX sees of the service's environment. kpathsea reads
// these over texmf.cnf, so documents cannot run commands or write outside the
// project, and per-user caches stay in the slot.
func texEnvironment(home, temporary, fmtDir string) []string {
	env := []string{
		"HOME=" + home,
		"TMPDIR=" + temporary,
		"TEXMFHOME=" + filepath.Join(home, "texmf"),
		"TEXMFVAR=" + filepath.Join(home, "texmf-var"),
		"TEXMFCONFIG=" + filepath.Join(home, "texmf-config"),
		"shell_escape=f",
		"openout_any=p",
		// Reads stay at TeX Live's default: luaotfload opens absolute paths, and
		// the slot's account already keeps other projects out of reach.
		"openin_any=a",
		// Unwrapped logs keep paths and messages on one line for the log parser.
		"max_print_line=10000",
	}
	if fmtDir != "" {
		// Trailing colon keeps kpathsea's default system format search paths.
		env = append(env, "TEXFORMATS="+fmtDir+":")
	}
	for _, key := range []string{"PATH", "LANG"} {
		if value, ok := os.LookupEnv(key); ok {
			env = append(env, key+"="+value)
		}
	}
	return env
}
