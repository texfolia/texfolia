package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/klauspost/compress/zstd"
)

const (
	// fmtHashVersion salts preambleHash so format layout changes cleanly miss old
	// R2 objects. v2 hashes the normalized preamble and more local resources.
	fmtHashVersion = "texfolia-fmt-v2"
	// Cap a single .fmt binary so pathological preambles never exhaust slot RAM or R2 limits.
	maxFmtBytes = 32 * 1024 * 1024
	// Maximum time spent dumping a precompiled preamble before falling back.
	maxPreambleBuildTimeout = 20 * time.Second
)

// preambleInfo describes a standard LaTeX preamble extracted from a project's main .tex file.
type preambleInfo struct {
	hash          string
	source        []byte
	bodyOffset    int
	preambleLines int
	main          []byte
}

// builtPreambleFmt holds a newly built .fmt binary to upload to R2 after the response finishes.
type builtPreambleFmt struct {
	engine string
	hash   string
	data   []byte
}

// preparedFmt holds the ready-to-use .fmt state for one compile.
type preparedFmt struct {
	hash   string
	fmtDir string
	info   *preambleInfo
	built  *builtPreambleFmt
}

type preambleSources struct {
	hashes map[string]string
	read   func(path string) ([]byte, error)
	store  *fmtStore
}

type preambleScan struct {
	refs         []preambleRef
	incompatible bool
}

func supportsPreambleCache(engine string) bool {
	return engine == "pdflatex"
}

// fmtCacheKey returns the R2 object key for a precompiled preamble format.
func fmtCacheKey(engine, preambleHash string) string {
	return "fmt/" + engine + "/" + preambleHash + ".fmt.zst"
}

// detectTeXLiveRelease returns the first line of `<engine> --version`, which
// embeds both the engine binary version and the TeX Live release year.
func detectTeXLiveRelease(engine string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, engine, "--version").Output()
	if err != nil {
		return "unknown"
	}
	for line := range strings.Lines(string(out)) {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			return trimmed
		}
	}
	return "unknown"
}

// stripTeXComment returns line up to the first unescaped '%'.
func stripTeXComment(line []byte) []byte {
	for i := 0; i < len(line); i++ {
		if line[i] == '\\' {
			i++
			continue
		}
		if line[i] == '%' {
			return line[:i]
		}
	}
	return line
}

// containsControlSeq reports whether uncommented TeX source contains \name as a
// standalone control sequence (not a prefix of a longer command name).
func containsControlSeq(src []byte, name string) bool {
	needle := "\\" + name
	offset := 0
	for {
		idx := bytes.Index(src[offset:], []byte(needle))
		if idx < 0 {
			return false
		}
		pos := offset + idx
		// Ensure the backslash itself is not escaped by an odd number of preceding backslashes.
		slashes := 0
		for j := pos - 1; j >= 0 && src[j] == '\\'; j-- {
			slashes++
		}
		after := pos + len(needle)
		nextIsLetter := after < len(src) && isASCIILetter(src[after])
		if slashes%2 == 0 && !nextIsLetter {
			return true
		}
		offset = pos + 1
	}
}

func isASCIILetter(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

// extractPreamble detects a standard LaTeX preamble up to \begin{document} in
// mainFile and computes a deterministic SHA-256 preambleHash covering engine,
// TeX Live release, main jobname, the normalized preamble source, and the
// content hashes of the local files a preamble can load.
func extractPreamble(engine, texLiveRelease, mainFile string, src preambleSources) (*preambleInfo, bool) {
	if !supportsPreambleCache(engine) {
		return nil, false
	}
	if _, ok := src.hashes[mainFile]; !ok {
		return nil, false
	}
	mainBytes, err := src.read(mainFile)
	if err != nil || len(mainBytes) == 0 {
		return nil, false
	}

	// Scan line by line to locate \begin{document} outside comments.
	bodyOffset := -1
	preambleLines := 0
	var uncommented bytes.Buffer
	lineStart := 0
	lineNum := 0
	for lineStart < len(mainBytes) {
		nl := bytes.IndexByte(mainBytes[lineStart:], '\n')
		var lineEnd, nextStart int
		if nl < 0 {
			lineEnd = len(mainBytes)
			nextStart = len(mainBytes)
		} else {
			lineEnd = lineStart + nl
			nextStart = lineEnd + 1
		}
		line := mainBytes[lineStart:lineEnd]
		code := stripTeXComment(line)
		trimmed := bytes.TrimLeft(code, " \t\r")
		if bytes.HasPrefix(trimmed, []byte(`\begin{document}`)) {
			bodyOffset = lineStart
			preambleLines = lineNum
			break
		}
		// If \begin{document} appears mid-line after non-whitespace tokens, treat
		// as non-standard structure and fall back to normal compilation.
		if bytes.Contains(code, []byte(`\begin{document}`)) {
			return nil, false
		}
		uncommented.Write(code)
		uncommented.WriteByte('\n')
		lineStart = nextStart
		lineNum++
	}
	if bodyOffset <= 0 {
		return nil, false
	}

	uncommentedBytes := uncommented.Bytes()
	// Require a standard LaTeX document class in the preamble.
	if !containsControlSeq(uncommentedBytes, "documentclass") {
		return nil, false
	}
	// Bail out on constructs incompatible with custom format dumping.
	if bytes.Contains(uncommentedBytes, []byte("endofdump")) ||
		containsControlSeq(uncommentedBytes, "dump") ||
		bytes.Contains(uncommentedBytes, []byte(`\begin{filecontents}`)) ||
		bytes.Contains(uncommentedBytes, []byte(`\begin{filecontents*}`)) {
		return nil, false
	}

	// Collect all local dependencies loaded before \begin{document}.
	deps, incompatible, err := collectPreambleDeps(uncommentedBytes, mainFile, src)
	if err != nil || incompatible {
		return nil, false
	}

	preambleSource := mainBytes[:bodyOffset]
	mainBase := strings.TrimSuffix(path.Base(mainFile), ".tex")
	hash := computePreambleHash(engine, texLiveRelease, mainBase, normalizePreamble(preambleSource), deps)
	return &preambleInfo{
		hash:          hash,
		source:        preambleSource,
		bodyOffset:    bodyOffset,
		preambleLines: preambleLines,
		main:          mainBytes,
	}, true
}

// normalizePreamble drops what TeX never reads from a preamble, so editing a
// comment or trailing spaces keeps its format. A line that is only a comment
// makes no token and goes. A comment right after code ends the line without
// a space, so its '%' stays; after a space it makes the same one space (or
// none, after a control word) as a plain line end, so it goes too. A preamble
// that changes catcodes may make '%' or spaces mean something else, so it is
// hashed as written.
func normalizePreamble(source []byte) []byte {
	if bytes.Contains(source, []byte("catcode")) {
		return source
	}
	var out bytes.Buffer
	out.Grow(len(source))
	for line := range bytes.Lines(source) {
		line = bytes.TrimSuffix(line, []byte("\n"))
		code := stripTeXComment(line)
		trimmed := bytes.TrimRight(code, " \t\r")
		if len(code) < len(line) {
			if len(bytes.TrimLeft(trimmed, " \t")) == 0 {
				continue
			}
			if len(trimmed) == len(code) {
				out.Write(code)
				out.WriteString("%\n")
				continue
			}
		}
		// Trailing spaces make no token beyond the line end's own.
		out.Write(trimmed)
		out.WriteByte('\n')
	}
	return out.Bytes()
}

// preambleResource reports whether a local file is one a preamble may load
// without naming it: classes, packages and the files they load by option,
// configuration, font definitions, languages, and biblatex styles.
func preambleResource(relPath string) bool {
	switch strings.ToLower(path.Ext(relPath)) {
	case ".cls", ".sty", ".clo", ".def", ".cfg", ".fd", ".ldf", ".bbx", ".cbx", ".lbx", ".dbx":
		return true
	}
	return false
}

// collectPreambleDeps finds the local files a preamble may load: every local
// resource (see preambleResource), whether or not the preamble names it, and
// the files the preamble and those resources reference, transitively. Each
// counts by its content hash, so only files whose references are unknown are
// read. Returns incompatible=true if an unsupported class/package (like
// subfiles) is detected.
func collectPreambleDeps(uncommentedPreamble []byte, mainFile string, src preambleSources) (map[string]string, bool, error) {
	baseDir := path.Dir(mainFile)
	depHashes := make(map[string]string)
	var queue []string
	visit := func(relPath string) {
		if _, seen := depHashes[relPath]; seen || relPath == mainFile {
			return
		}
		depHashes[relPath] = src.hashes[relPath]
		queue = append(queue, relPath)
	}
	follow := func(refs []preambleRef) {
		for _, ref := range refs {
			if resolved, found := resolveLocalFile(ref.name, ref.defaultExt, baseDir, src.hashes); found {
				visit(resolved)
			}
		}
	}
	for relPath := range src.hashes {
		if preambleResource(relPath) {
			visit(relPath)
		}
	}
	refs, incompatible := scanPreambleRefs(uncommentedPreamble)
	if incompatible {
		return nil, true, nil
	}
	follow(refs)
	for len(queue) > 0 {
		relPath := queue[0]
		queue = queue[1:]
		scanned, err := src.store.scan(src.hashes[relPath], func() ([]byte, error) { return src.read(relPath) })
		if err != nil {
			return nil, false, err
		}
		if scanned.incompatible {
			return nil, true, nil
		}
		follow(scanned.refs)
	}
	return depHashes, false, nil
}

func stripAllTeXComments(data []byte) []byte {
	var out bytes.Buffer
	out.Grow(len(data))
	start := 0
	for start < len(data) {
		nl := bytes.IndexByte(data[start:], '\n')
		var end, next int
		if nl < 0 {
			end = len(data)
			next = len(data)
		} else {
			end = start + nl
			next = end + 1
		}
		out.Write(stripTeXComment(data[start:end]))
		out.WriteByte('\n')
		start = next
	}
	return out.Bytes()
}

type preambleRef struct {
	name       string
	defaultExt string
}

// scanPreambleRefs extracts file/package/class names referenced by standard
// LaTeX preamble commands in comment-stripped TeX source.
func scanPreambleRefs(src []byte) ([]preambleRef, bool) {
	var refs []preambleRef
	i := 0
	for i < len(src) {
		if src[i] != '\\' {
			i++
			continue
		}
		i++
		if i >= len(src) {
			break
		}
		if !isASCIILetter(src[i]) {
			// Single-character control symbol (e.g. \\, \%).
			i++
			continue
		}
		cmdStart := i
		for i < len(src) && isASCIILetter(src[i]) {
			i++
		}
		cmd := string(src[cmdStart:i])

		var defaultExt string
		var multi, allowBare bool
		switch cmd {
		case "documentclass", "LoadClass", "LoadClassWithOptions":
			defaultExt = ".cls"
		case "usepackage", "RequirePackage", "RequirePackageWithOptions":
			defaultExt = ".sty"
			multi = true
		case "input":
			defaultExt = ".tex"
			allowBare = true
		case "include", "InputIfFileExists":
			defaultExt = ".tex"
		default:
			continue
		}

		// Skip whitespace and optional [...] arguments (supports multiline options).
		i = skipSpaces(src, i)
		for i < len(src) && src[i] == '[' {
			i = skipBalanced(src, i, '[', ']')
			i = skipSpaces(src, i)
		}

		var rawArg string
		if i < len(src) && src[i] == '{' {
			end := skipBalanced(src, i, '{', '}')
			if end > i+1 {
				rawArg = string(src[i+1 : end-1])
			}
			i = end
		} else if allowBare {
			argStart := i
			for i < len(src) && !isTeXSpace(src[i]) && src[i] != '{' && src[i] != '}' && src[i] != '\\' {
				i++
			}
			rawArg = string(src[argStart:i])
		} else {
			continue
		}

		if rawArg == "" {
			continue
		}
		items := []string{rawArg}
		if multi {
			items = strings.Split(rawArg, ",")
		}
		for _, item := range items {
			name := strings.TrimSpace(item)
			if name == "" {
				continue
			}
			if (defaultExt == ".cls" || defaultExt == ".sty") && name == "subfiles" {
				return nil, true
			}
			refs = append(refs, preambleRef{name: name, defaultExt: defaultExt})
		}
	}
	return refs, false
}

func isTeXSpace(b byte) bool {
	return b == ' ' || b == '\t' || b == '\n' || b == '\r'
}

func skipSpaces(src []byte, i int) int {
	for i < len(src) && isTeXSpace(src[i]) {
		i++
	}
	return i
}

func skipBalanced(src []byte, i int, open, close byte) int {
	if i >= len(src) || src[i] != open {
		return i
	}
	depth := 0
	for i < len(src) {
		if src[i] == '\\' && i+1 < len(src) {
			i += 2
			continue
		}
		if src[i] == open {
			depth++
		} else if src[i] == close {
			depth--
			if depth == 0 {
				return i + 1
			}
		}
		i++
	}
	return i
}

func resolveLocalFile(name, defaultExt, baseDir string, files map[string]string) (string, bool) {
	cleaned := strings.TrimPrefix(path.Clean(name), "./")
	if cleaned == "" || cleaned == "." || strings.HasPrefix(cleaned, "..") {
		return "", false
	}
	candidates := make([]string, 0, 4)
	addCandidates := func(prefix string) {
		p := cleaned
		if prefix != "" && prefix != "." {
			p = path.Clean(prefix + "/" + cleaned)
		}
		candidates = append(candidates, p)
		if path.Ext(p) == "" && defaultExt != "" {
			candidates = append(candidates, p+defaultExt)
		}
	}
	addCandidates(baseDir)
	if baseDir != "." && baseDir != "" {
		addCandidates("")
	}
	for _, candidate := range candidates {
		if _, ok := files[candidate]; ok {
			return candidate, true
		}
	}
	return "", false
}

func computePreambleHash(engine, texLiveRelease, mainBase string, preambleSource []byte, deps map[string]string) string {
	sum := sha256.New()
	writeField := func(b []byte) {
		_, _ = sum.Write(b)
		_, _ = sum.Write([]byte{0})
	}
	writeField([]byte(fmtHashVersion))
	writeField([]byte(engine))
	writeField([]byte(texLiveRelease))
	writeField([]byte(mainBase))
	writeField(preambleSource)
	if len(deps) > 0 {
		paths := make([]string, 0, len(deps))
		for p := range deps {
			paths = append(paths, p)
		}
		sort.Strings(paths)
		for _, p := range paths {
			writeField([]byte(p))
			writeField([]byte(deps[p]))
		}
	}
	return hex.EncodeToString(sum.Sum(nil))
}

// buildStrippedMain replaces the preamble lines before \begin{document} with
// '%' comment lines so TeX skips the already-dumped preamble while preserving
// exact 1-based line numbers for SyncTeX and diagnostics.
func buildStrippedMain(mainBytes []byte, info *preambleInfo) []byte {
	var buf bytes.Buffer
	buf.Grow(info.preambleLines*2 + len(mainBytes) - info.bodyOffset)
	for range info.preambleLines {
		buf.WriteString("%\n")
	}
	buf.Write(mainBytes[info.bodyOffset:])
	return buf.Bytes()
}

func compressFmt(data []byte) ([]byte, error) {
	var out bytes.Buffer
	encoder, err := zstd.NewWriter(&out, zstd.WithEncoderConcurrency(1), zstd.WithEncoderLevel(zstd.SpeedFastest))
	if err != nil {
		return nil, err
	}
	if _, err := encoder.Write(data); err != nil {
		_ = encoder.Close()
		return nil, err
	}
	if err := encoder.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func decompressFmt(r io.Reader) ([]byte, error) {
	decoder, err := zstd.NewReader(r, zstd.WithDecoderConcurrency(1), zstd.WithDecoderMaxMemory(64*1024*1024))
	if err != nil {
		return nil, err
	}
	defer decoder.Close()
	data, err := io.ReadAll(io.LimitReader(decoder, maxFmtBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) == 0 || len(data) > maxFmtBytes {
		return nil, errors.New("decompressed format exceeds limit")
	}
	return data, nil
}

// isFormatError reports whether TeX failed because the precompiled .fmt file
// was rejected or unreadable (rather than a user error in the document body).
func isFormatError(parts ...string) bool {
	for _, part := range parts {
		if strings.Contains(part, "Fatal format file error") ||
			strings.Contains(part, "I'm stymied") ||
			strings.Contains(part, "can't find the format file") {
			return true
		}
	}
	return false
}

// errUnusablePreamble marks a format dump that failed because of the
// preamble itself, so trying it again would fail again.
var errUnusablePreamble = errors.New("preamble cannot be dumped to a format")

// preambleLookup finds a project's preamble once its sources can be read,
// and brings its format into the container's store from R2 when it is
// missing there. It returns nil when the project has no usable preamble.
type preambleLookup func(ctx context.Context, src preambleSources) *preambleInfo

// lookupPreamble is the service's preambleLookup for one main file, or nil
// when the build cannot use a format.
func (s *service) lookupPreamble(engine, mainFile string, clean bool) preambleLookup {
	if clean || !supportsPreambleCache(engine) || s.fmt == nil {
		return nil
	}
	return func(ctx context.Context, src preambleSources) *preambleInfo {
		src.store = s.fmt
		info, ok := extractPreamble(engine, s.engineRelease(engine), mainFile, src)
		if !ok {
			return nil
		}
		key := fmtKey(engine, info.hash)
		if _, held := s.fmt.lookup(key); held || s.fmt.hasFailed(key) || s.artifacts == nil {
			return info
		}
		body, _, err := s.artifacts.get(ctx, fmtCacheKey(engine, info.hash))
		if err != nil {
			return info
		}
		data, err := decompressFmt(body)
		_ = body.Close()
		if err == nil {
			_, _ = s.fmt.put(key, data)
		}
		return info
	}
}

func (s *slot) fmtDir() string {
	return filepath.Join(s.dir, "fmt")
}

// linkFmt hard-links a stored format into the slot's format folder, which TeX
// searches, and unlinks any other. The link keeps the file readable for this
// compile even when the store evicts it meanwhile.
func (s *slot) linkFmt(stored, hash string) (string, error) {
	dir := s.fmtDir()
	if err := serviceDir(dir, s.box != nil); err != nil {
		return "", err
	}
	name := hash + ".fmt"
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", err
	}
	for _, entry := range entries {
		if entry.Name() != name {
			_ = os.Remove(filepath.Join(dir, entry.Name()))
		}
	}
	target := filepath.Join(dir, name)
	if linked, err := os.Lstat(target); err == nil {
		if source, err := os.Stat(stored); err == nil && os.SameFile(linked, source) {
			return dir, nil
		}
		if err := os.Remove(target); err != nil {
			return "", err
		}
	}
	if err := os.Link(stored, target); err != nil {
		return "", err
	}
	return dir, nil
}

// preparePreambleFmt resolves or builds the precompiled .fmt binary for p.
// Any failure returns nil so compilation falls back transparently. A fast
// pass never waits for a dump: it returns the preamble to build in the
// background instead, once its PDF is out.
func (s *slot) preparePreambleFmt(ctx context.Context, p project, fastPass bool, timeout time.Duration, timing *engineTiming) (*preparedFmt, *preambleInfo) {
	info := p.preamble
	if p.clean || info == nil || p.fmt == nil {
		return nil, nil
	}
	key := fmtKey(p.engine, info.hash)
	if stored, ok := p.fmt.lookup(key); ok {
		if dir, err := s.linkFmt(stored, info.hash); err == nil {
			hit := true
			timing.PreambleCacheHit = &hit
			timing.PreambleStatus = "hit"
			return &preparedFmt{hash: info.hash, fmtDir: dir, info: info}, nil
		}
	}
	miss := false
	timing.PreambleCacheHit = &miss
	if p.fmt.hasFailed(key) {
		timing.PreambleStatus = "failed"
		return nil, nil
	}
	if fastPass {
		timing.PreambleStatus = "deferred"
		return nil, info
	}
	if !p.fmt.claimBuild(key) {
		timing.PreambleStatus = "busy"
		return nil, nil
	}
	defer p.fmt.finishBuild(key)
	buildStart := time.Now()
	data, err := s.buildPreambleFmt(ctx, p, info, timeout)
	timing.PreambleBuildMs = elapsedMs(buildStart)
	if err != nil {
		if errors.Is(err, errUnusablePreamble) {
			p.fmt.markFailed(key)
			timing.PreambleStatus = "failed"
		}
		return nil, nil
	}
	timing.PreambleStatus = "built"
	stored, err := p.fmt.put(key, data)
	if err != nil {
		return nil, nil
	}
	dir, err := s.linkFmt(stored, info.hash)
	if err != nil {
		return nil, nil
	}
	return &preparedFmt{
		hash:   info.hash,
		fmtDir: dir,
		info:   info,
		built:  &builtPreambleFmt{engine: p.engine, hash: info.hash, data: data},
	}, nil
}

// fmtBuild is a format dump that runs after a fast pass, in the slot that
// ran it. The slot stays taken until it is done.
type fmtBuild struct {
	done    chan struct{}
	built   *builtPreambleFmt
	buildMs *float64
}

func (b *fmtBuild) wait() {
	if b != nil {
		<-b.done
	}
}

// buildPreambleFmtLater dumps a format while the fast pass's PDF streams, so
// the project's next compile loads it. Nil when another slot is dumping it.
func (s *slot) buildPreambleFmtLater(p project, info *preambleInfo) *fmtBuild {
	key := fmtKey(p.engine, info.hash)
	if !p.fmt.claimBuild(key) {
		return nil
	}
	b := &fmtBuild{done: make(chan struct{})}
	go func() {
		defer close(b.done)
		defer p.fmt.finishBuild(key)
		started := time.Now()
		data, err := s.buildPreambleFmt(context.Background(), p, info, maxPreambleBuildTimeout)
		b.buildMs = elapsedMs(started)
		if err != nil {
			if errors.Is(err, errUnusablePreamble) {
				p.fmt.markFailed(key)
			}
			return
		}
		if _, err := p.fmt.put(key, data); err == nil {
			b.built = &builtPreambleFmt{engine: p.engine, hash: info.hash, data: data}
		}
	}()
	return b
}

// buildPreambleFmt dumps the preamble with iniTeX in the slot's sandbox. An
// error wrapping errUnusablePreamble means the preamble itself failed.
func (s *slot) buildPreambleFmt(ctx context.Context, p project, info *preambleInfo, timeout time.Duration) ([]byte, error) {
	buildTimeout := min(timeout, maxPreambleBuildTimeout)
	if buildTimeout <= 0 {
		return nil, context.DeadlineExceeded
	}
	fmtCtx, cancel := context.WithTimeout(ctx, buildTimeout)
	defer cancel()

	buildDir := filepath.Join(s.runDir(), "tmp", "fmtbuild")
	_ = os.RemoveAll(buildDir)
	if err := s.box.mkdir(buildDir); err != nil {
		return nil, err
	}
	defer func() { _ = os.RemoveAll(buildDir) }()

	var preambleBuf bytes.Buffer
	preambleBuf.Write(info.source)
	if len(info.source) == 0 || info.source[len(info.source)-1] != '\n' {
		preambleBuf.WriteByte('\n')
	}
	preambleBuf.WriteString("\\dump\n")
	preamblePath := filepath.Join(buildDir, "preamble.tex")
	if err := os.WriteFile(preamblePath, preambleBuf.Bytes(), 0600); err != nil {
		return nil, err
	}
	if err := s.box.share(preamblePath); err != nil {
		return nil, err
	}

	mainBase := strings.TrimSuffix(path.Base(p.mainFile), ".tex")
	cmd := limitedCommand(fmtCtx, s.box, p.engine,
		"-ini",
		"-no-shell-escape",
		"-interaction=nonstopmode",
		"-jobname="+mainBase,
		"-output-directory="+buildDir,
		"&"+p.engine,
		preamblePath,
	)
	cmd.Dir = filepath.Join(s.source(), filepath.FromSlash(path.Dir(p.mainFile)))
	cmd.Env = texEnvironment(s.home(), filepath.Join(s.runDir(), "tmp"), "")
	cmd.Stdout = io.Discard
	cmd.Stderr = io.Discard
	if err := runLimited(cmd, s.box); err != nil {
		var exit *exec.ExitError
		switch {
		case ctx.Err() != nil:
			// The compile was cancelled or ran out of time; the preamble may be fine.
		case fmtCtx.Err() != nil:
			// A preamble that takes the whole dump limit would take it again.
			if buildTimeout >= maxPreambleBuildTimeout {
				return nil, errors.Join(errUnusablePreamble, err)
			}
		case errors.As(err, &exit) && exit.ExitCode() != limiterFailed:
			return nil, errors.Join(errUnusablePreamble, err)
		}
		return nil, err
	}

	root, err := os.OpenRoot(buildDir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	file, err := openRegular(root, mainBase+".fmt")
	if errors.Is(err, fs.ErrNotExist) {
		return nil, errors.Join(errUnusablePreamble, err)
	}
	if err != nil {
		return nil, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxFmtBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) == 0 || len(data) > maxFmtBytes {
		return nil, errors.Join(errUnusablePreamble, errors.New("dumped format size out of bounds"))
	}
	return data, nil
}

// writeStrippedMain replaces the main.tex hard-link in the run directory with
// the preamble-stripped body file and returns a cleanup function that restores
// the original hard-link to the read-only blob.
func (s *slot) writeStrippedMain(p project, pf *preparedFmt) (func(), error) {
	mainPath := filepath.Join(s.source(), filepath.FromSlash(p.mainFile))
	blobPath := p.files[p.mainFile]
	stripped := buildStrippedMain(pf.info.main, pf.info)
	if err := os.Remove(mainPath); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	restore := func() {
		_ = os.Remove(mainPath)
		_ = os.Link(blobPath, mainPath)
	}
	if err := os.WriteFile(mainPath, stripped, 0600); err != nil {
		restore()
		return nil, err
	}
	if err := s.box.share(mainPath); err != nil {
		restore()
		return nil, err
	}
	return restore, nil
}
