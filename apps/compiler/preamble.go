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
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/klauspost/compress/zstd"
)

const (
	// fmtHashVersion salts preambleHash so format layout changes cleanly miss old R2 objects.
	fmtHashVersion = "texfolia-fmt-v1"
	// Cap a single .fmt binary so pathological preambles never exhaust slot RAM or R2 limits.
	maxFmtBytes = 32 * 1024 * 1024
	// Bounded in-RAM .fmt cache per slot; cleared on slot.wipe().
	maxSlotFmtEntries = 4
	maxSlotFmtBytes   = 64 * 1024 * 1024
	// Maximum time spent dumping a precompiled preamble before falling back.
	maxPreambleBuildTimeout = 20 * time.Second
)

// preambleInfo describes a standard LaTeX preamble extracted from a project's main .tex file.
type preambleInfo struct {
	hash          string
	source        []byte
	bodyOffset    int
	preambleLines int
}

// builtPreambleFmt holds a newly built .fmt binary to upload to R2 after the response finishes.
type builtPreambleFmt struct {
	engine string
	hash   string
	data   []byte
}

// preparedFmt holds the ready-to-use .fmt state for one compile.
type preparedFmt struct {
	hash    string
	fmtDir  string
	info    *preambleInfo
	mainRaw []byte
	built   *builtPreambleFmt
}

// supportsPreambleCache reports whether engine safely supports iniTeX .fmt dumping.
// XeTeX cannot \dump native OpenType fonts (which xelatex.fmt preloads), and
// LuaTeX does not persist luaotfload/Lua callback state across \dump.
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
// TeX Live release, main jobname, preamble source, and hashes of any local
// .cls/.sty/.tex files loaded before \begin{document}.
func extractPreamble(engine, texLiveRelease, mainFile string, files map[string]string) (*preambleInfo, []byte, bool) {
	if !supportsPreambleCache(engine) {
		return nil, nil, false
	}
	mainBlob, ok := files[mainFile]
	if !ok {
		return nil, nil, false
	}
	mainBytes, err := os.ReadFile(mainBlob)
	if err != nil || len(mainBytes) == 0 {
		return nil, nil, false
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
			return nil, nil, false
		}
		uncommented.Write(code)
		uncommented.WriteByte('\n')
		lineStart = nextStart
		lineNum++
	}
	if bodyOffset <= 0 {
		return nil, nil, false
	}

	uncommentedBytes := uncommented.Bytes()
	// Require a standard LaTeX document class in the preamble.
	if !containsControlSeq(uncommentedBytes, "documentclass") {
		return nil, nil, false
	}
	// Bail out on constructs incompatible with custom format dumping.
	if bytes.Contains(uncommentedBytes, []byte("endofdump")) ||
		containsControlSeq(uncommentedBytes, "dump") ||
		bytes.Contains(uncommentedBytes, []byte(`\begin{filecontents}`)) ||
		bytes.Contains(uncommentedBytes, []byte(`\begin{filecontents*}`)) {
		return nil, nil, false
	}

	// Collect all local dependencies loaded before \begin{document}.
	deps, incompatible, err := collectPreambleDeps(uncommentedBytes, mainFile, files)
	if err != nil || incompatible {
		return nil, nil, false
	}

	preambleSource := mainBytes[:bodyOffset]
	mainBase := strings.TrimSuffix(path.Base(mainFile), ".tex")
	hash := computePreambleHash(engine, texLiveRelease, mainBase, preambleSource, deps)
	return &preambleInfo{
		hash:          hash,
		source:        preambleSource,
		bodyOffset:    bodyOffset,
		preambleLines: preambleLines,
	}, mainBytes, true
}

// collectPreambleDeps finds all local .cls/.sty/.tex files referenced (directly
// or transitively) before \begin{document}, plus any local .cls/.sty files in
// the project so edits to local class/style files always invalidate the hash.
// Returns incompatible=true if an unsupported class/package (like subfiles) is detected.
func collectPreambleDeps(uncommentedPreamble []byte, mainFile string, files map[string]string) (map[string]string, bool, error) {
	baseDir := path.Dir(mainFile)
	depHashes := make(map[string]string)
	visited := make(map[string]bool)

	addDep := func(relPath string) ([]byte, error) {
		if visited[relPath] {
			return nil, nil
		}
		visited[relPath] = true
		blobPath, exists := files[relPath]
		if !exists {
			return nil, nil
		}
		data, err := os.ReadFile(blobPath)
		if err != nil {
			return nil, err
		}
		sum := sha256.Sum256(data)
		depHashes[relPath] = hex.EncodeToString(sum[:])
		return data, nil
	}

	// Always include every local .cls and .sty in the project: they are
	// preamble-only resources and may be loaded via macros or options.
	var projectStyleFiles []string
	for relPath := range files {
		lower := strings.ToLower(relPath)
		if strings.HasSuffix(lower, ".cls") || strings.HasSuffix(lower, ".sty") {
			projectStyleFiles = append(projectStyleFiles, relPath)
		}
	}
	sort.Strings(projectStyleFiles)

	queue := [][]byte{uncommentedPreamble}
	for _, relPath := range projectStyleFiles {
		data, err := addDep(relPath)
		if err != nil {
			return nil, false, err
		}
		if len(data) > 0 {
			queue = append(queue, stripAllTeXComments(data))
		}
	}

	for len(queue) > 0 {
		src := queue[0]
		queue = queue[1:]
		refs, incompatible := scanPreambleRefs(src)
		if incompatible {
			return nil, true, nil
		}
		for _, ref := range refs {
			resolved, found := resolveLocalFile(ref.name, ref.defaultExt, baseDir, files)
			if !found || visited[resolved] {
				continue
			}
			data, err := addDep(resolved)
			if err != nil {
				return nil, false, err
			}
			if len(data) > 0 {
				queue = append(queue, stripAllTeXComments(data))
			}
		}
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

func (s *slot) fmtDir() string {
	return filepath.Join(s.dir, "fmt")
}

func (s *slot) getSlotFmt(key string) ([]byte, bool) {
	if s.fmtCache == nil {
		return nil, false
	}
	data, ok := s.fmtCache[key]
	if ok {
		// Move to most-recently-used end.
		s.fmtCacheOrder = slices.DeleteFunc(s.fmtCacheOrder, func(k string) bool { return k == key })
		s.fmtCacheOrder = append(s.fmtCacheOrder, key)
	}
	return data, ok
}

func (s *slot) putSlotFmt(key string, data []byte) {
	if int64(len(data)) > maxSlotFmtBytes {
		return
	}
	if s.fmtCache == nil {
		s.fmtCache = make(map[string][]byte)
	}
	if existing, existed := s.fmtCache[key]; existed {
		s.fmtCacheBytes -= int64(len(existing))
		s.fmtCacheOrder = slices.DeleteFunc(s.fmtCacheOrder, func(k string) bool { return k == key })
	}
	for len(s.fmtCacheOrder) > 0 && (len(s.fmtCache) >= maxSlotFmtEntries || s.fmtCacheBytes+int64(len(data)) > maxSlotFmtBytes) {
		evict := s.fmtCacheOrder[0]
		s.fmtCacheOrder = s.fmtCacheOrder[1:]
		if old, ok := s.fmtCache[evict]; ok {
			s.fmtCacheBytes -= int64(len(old))
			delete(s.fmtCache, evict)
		}
	}
	s.fmtCache[key] = data
	s.fmtCacheOrder = append(s.fmtCacheOrder, key)
	s.fmtCacheBytes += int64(len(data))
}

func (s *slot) dropSlotFmt(key, hash string) {
	if old, ok := s.fmtCache[key]; ok {
		s.fmtCacheBytes -= int64(len(old))
		delete(s.fmtCache, key)
		s.fmtCacheOrder = slices.DeleteFunc(s.fmtCacheOrder, func(k string) bool { return k == key })
	}
	_ = os.Remove(filepath.Join(s.fmtDir(), hash+".fmt"))
}

// ensureFmtFile materializes data at <slot>/fmt/<hash>.fmt as a read-only
// service-owned file shared with the slot's sandbox.
func (s *slot) ensureFmtFile(hash string, data []byte) (string, error) {
	dir := s.fmtDir()
	if err := serviceDir(dir, s.box != nil); err != nil {
		return "", err
	}
	target := filepath.Join(dir, hash+".fmt")
	if info, err := os.Lstat(target); err == nil && info.Mode().IsRegular() && info.Size() == int64(len(data)) {
		return dir, nil
	}
	tmp := target + ".tmp"
	_ = os.Remove(tmp)
	if err := os.WriteFile(tmp, data, 0600); err != nil {
		return "", err
	}
	if err := s.box.share(tmp); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return dir, nil
}

// preparePreambleFmt resolves or builds the precompiled .fmt binary for p.
// Any failure returns nil without error so compilation falls back transparently.
func (s *slot) preparePreambleFmt(ctx context.Context, p project, timeout time.Duration, timing *engineTiming) *preparedFmt {
	if p.clean || !supportsPreambleCache(p.engine) {
		return nil
	}
	info, mainRaw, ok := extractPreamble(p.engine, p.texLiveRelease, p.mainFile, p.files)
	if !ok {
		return nil
	}
	memKey := p.engine + ":" + info.hash

	// 1. Check slot RAM cache.
	if data, hit := s.getSlotFmt(memKey); hit {
		if dir, err := s.ensureFmtFile(info.hash, data); err == nil {
			hitVal := true
			timing.PreambleCacheHit = &hitVal
			return &preparedFmt{hash: info.hash, fmtDir: dir, info: info, mainRaw: mainRaw}
		}
	}

	// 2. Check R2 artifacts bucket.
	if p.artifacts != nil {
		if body, _, err := p.artifacts.get(ctx, fmtCacheKey(p.engine, info.hash)); err == nil {
			data, decErr := decompressFmt(body)
			_ = body.Close()
			if decErr == nil {
				s.putSlotFmt(memKey, data)
				if dir, err := s.ensureFmtFile(info.hash, data); err == nil {
					hitVal := true
					timing.PreambleCacheHit = &hitVal
					return &preparedFmt{hash: info.hash, fmtDir: dir, info: info, mainRaw: mainRaw}
				}
			}
		}
	}

	// 3. Cache miss: dump .fmt via iniTeX inside the slot sandbox.
	missVal := false
	timing.PreambleCacheHit = &missVal
	buildStart := time.Now()
	data, err := s.buildPreambleFmt(ctx, p, info, timeout)
	timing.PreambleBuildMs = elapsedMs(buildStart)
	if err != nil {
		return nil
	}
	s.putSlotFmt(memKey, data)
	dir, err := s.ensureFmtFile(info.hash, data)
	if err != nil {
		return nil
	}
	return &preparedFmt{
		hash:    info.hash,
		fmtDir:  dir,
		info:    info,
		mainRaw: mainRaw,
		built:   &builtPreambleFmt{engine: p.engine, hash: info.hash, data: data},
	}
}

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
		return nil, err
	}

	root, err := os.OpenRoot(buildDir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	file, err := openRegular(root, mainBase+".fmt")
	if err != nil {
		return nil, err
	}
	defer file.Close()
	stat, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if stat.Size() <= 0 || stat.Size() > maxFmtBytes {
		return nil, errors.New("dumped format size out of bounds")
	}
	data, err := io.ReadAll(io.LimitReader(file, maxFmtBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) == 0 || len(data) > maxFmtBytes {
		return nil, errors.New("dumped format size out of bounds")
	}
	return data, nil
}

// writeStrippedMain replaces the main.tex hard-link in the run directory with
// the preamble-stripped body file and returns a cleanup function that restores
// the original hard-link to the read-only blob.
func (s *slot) writeStrippedMain(p project, pf *preparedFmt) (func(), error) {
	mainPath := filepath.Join(s.source(), filepath.FromSlash(p.mainFile))
	blobPath := p.files[p.mainFile]
	stripped := buildStrippedMain(pf.mainRaw, pf.info)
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
