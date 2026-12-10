package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

// Room for a list of maxSourceFiles sources at the longest paths, each with
// its JSON escapes and object key.
const maxJobBytes = 2 * 1024 * 1024
const maxInlineJobBytes = 16 * 1024 * 1024

type job struct {
	ProjectID string `json:"projectId"`
	Engine    string `json:"engine"`
	MainFile  string `json:"mainFile"`
	// Ignore the build cache, as after a build that the cache may have broken.
	Clean bool `json:"clean"`
	// Run a single TeX pass reusing cached auxiliary files when available.
	Fast bool `json:"fast"`
	// Every saved source, as the app read it when the build was asked for.
	Sources       []sourceEntry  `json:"sources"`
	InlineSources []inlineSource `json:"inlineSources,omitempty"`
	// Seconds since the Unix epoch that TeX writes as the PDF's creation date
	// and derives its /ID from, so the same sources give the same bytes.
	// TeX's date macros still read the clock (no FORCE_SOURCE_DATE).
	SourceDateEpoch int64 `json:"sourceDateEpoch,omitempty"`

	// Sources, checked.
	files []savedFile
}

type inlineSource struct {
	Path    string `json:"path"`
	Content []byte `json:"content"`
}

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$`)

func parseJob(body io.Reader) (*job, error) {
	invalid := &httpError{status: 400, message: "Invalid compile job"}
	limited := &io.LimitedReader{R: body, N: maxInlineJobBytes + 1}
	decoder := json.NewDecoder(limited)
	decoder.DisallowUnknownFields()
	var parsed job
	if decoder.Decode(&parsed) != nil || decoder.Decode(new(json.RawMessage)) != io.EOF || limited.N == 0 ||
		!uuidPattern.MatchString(parsed.ProjectID) || (parsed.Sources == nil) == (parsed.InlineSources == nil) {
		return nil, invalid
	}
	if _, known := engines[parsed.Engine]; !known {
		return nil, &httpError{status: 400, message: "Unknown engine"}
	}
	if parsed.SourceDateEpoch < 0 {
		return nil, invalid
	}
	if !sourcePath(parsed.MainFile) || !strings.HasSuffix(parsed.MainFile, ".tex") {
		return nil, &httpError{status: 400, message: "Invalid main file"}
	}
	if parsed.InlineSources != nil {
		if err := checkInlineSources(parsed.MainFile, parsed.InlineSources); err != nil {
			return nil, err
		}
		return &parsed, nil
	}
	if maxInlineJobBytes+1-limited.N > maxJobBytes {
		return nil, invalid
	}
	files, err := listedFiles(parsed.ProjectID, parsed.Sources)
	if err != nil {
		return nil, invalid
	}
	parsed.files = files
	return &parsed, nil
}

func checkInlineSources(mainFile string, sources []inlineSource) error {
	seen := make(map[string]bool, len(sources))
	files := make([]savedFile, 0, len(sources))
	for _, source := range sources {
		if seen[source.Path] || source.Content == nil {
			return &httpError{status: 400, message: "Invalid or duplicate inline source"}
		}
		seen[source.Path] = true
		files = append(files, savedFile{path: source.Path, size: int64(len(source.Content))})
	}
	if err := checkFiles(mainFile, files); err != nil {
		return err
	}
	for path := range seen {
		for parent := filepath.Dir(path); parent != "."; parent = filepath.Dir(parent) {
			if seen[parent] {
				return &httpError{status: 400, message: "A source path is also a directory"}
			}
		}
	}
	return nil
}

func (s *slot) stageInline(ctx context.Context, sources []inlineSource) (map[string]string, error) {
	paths := make(map[string]string, len(sources))
	var mu sync.Mutex
	for _, source := range sources {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		digest := sha256.Sum256(source.Content)
		hash := hex.EncodeToString(digest[:])
		if _, exists := s.blobs[hash]; !exists {
			if err := s.storeBlob(&mu, hash, bytes.NewReader(source.Content)); err != nil {
				return nil, err
			}
		}
		paths[source.Path] = s.blobs[hash].path
	}
	return paths, nil
}

// The body of POST /prewarm. Hydrates a slot's blobs and build cache, and
// the container's preamble format for the main file, without running TeX.
type prewarmJob struct {
	ProjectID string `json:"projectId"`
	Engine    string `json:"engine,omitempty"`
	MainFile  string `json:"mainFile,omitempty"`
	// Every saved source, as for a compile.
	Sources []sourceEntry `json:"sources"`

	files []savedFile
}

func parsePrewarmJob(body io.Reader) (*prewarmJob, error) {
	invalid := &httpError{status: 400, message: "Invalid prewarm job"}
	decoder := json.NewDecoder(io.LimitReader(body, maxJobBytes))
	decoder.DisallowUnknownFields()
	var parsed prewarmJob
	if decoder.Decode(&parsed) != nil || !uuidPattern.MatchString(parsed.ProjectID) || parsed.Sources == nil {
		return nil, invalid
	}
	if parsed.Engine != "" {
		if _, known := engines[parsed.Engine]; !known {
			return nil, &httpError{status: 400, message: "Unknown engine"}
		}
	}
	if parsed.MainFile != "" && (parsed.Engine == "" || !sourcePath(parsed.MainFile) || !strings.HasSuffix(parsed.MainFile, ".tex")) {
		return nil, &httpError{status: 400, message: "Invalid main file"}
	}
	files, err := listedFiles(parsed.ProjectID, parsed.Sources)
	if err != nil {
		return nil, invalid
	}
	parsed.files = files
	return &parsed, nil
}

// cacheKey is where one engine's build cache for a project lives.
func cacheKey(projectID, engine string) string {
	return "projects/" + projectID + "/caches/" + engine + ".tar.zst"
}

// bibDigest summarizes every bibliography-related source file in the project so
// a single-pass preview can tell when biber/bibtex inputs changed.
func bibDigest(files []savedFile) string {
	var bib []savedFile
	for _, file := range files {
		lower := strings.ToLower(file.path)
		for _, suffix := range []string{".bib", ".bst", ".bbx", ".cbx", ".dbx"} {
			if strings.HasSuffix(lower, suffix) {
				bib = append(bib, file)
				break
			}
		}
	}
	if len(bib) == 0 {
		return ""
	}
	slices.SortFunc(bib, func(a, b savedFile) int {
		return strings.Compare(a.path, b.path)
	})
	sum := sha256.New()
	for _, file := range bib {
		_, _ = sum.Write([]byte(file.path))
		_, _ = sum.Write([]byte{0})
		_, _ = sum.Write([]byte(file.hash))
		_, _ = sum.Write([]byte{'\n'})
	}
	return hex.EncodeToString(sum.Sum(nil))
}

// buildKey is where a compile's outputs live.
func buildKey(projectID, compileID, path string) string {
	return "projects/" + projectID + "/builds/" + compileID + "/" + path
}

// checkFiles holds a saved project to the limits every compile has.
func checkFiles(mainFile string, files []savedFile) error {
	if len(files) > maxSourceFiles {
		return &httpError{status: 422, message: tooManyFiles}
	}
	paths := make(map[string]bool, len(files))
	var size int64
	for _, file := range files {
		if !sourcePath(file.path) {
			return &httpError{status: 422, message: "The project has an invalid file path: " + file.path}
		}
		paths[file.path] = true
		size += file.size
	}
	if size >= maxProjectBytes {
		return &httpError{status: 413, message: "Project exceeds 10 MiB"}
	}
	if !paths[mainFile] {
		return &httpError{status: 422, message: "The main file " + mainFile + " is not saved in the project"}
	}
	return nil
}

// fetch brings the slot to the project's saved state: the sources it lacks
// from storage, and the engine's cache when the slot does not have it.
// With a lookup, it also finds the preamble and its format while the rest
// downloads; the returned function waits for that, and must be called.
func (s *slot) fetch(ctx context.Context, request *job, files []savedFile, sources, artifacts objects, timing *engineTiming, lookup preambleLookup) (map[string]string, func() *preambleInfo, error) {
	if err := checkFiles(request.MainFile, files); err != nil {
		return nil, nil, err
	}
	s.dropChangedBlobs()
	expected := make(map[string]bool, len(files))
	var missing []savedFile
	for _, file := range files {
		if !expected[file.hash] {
			if _, held := s.blobs[file.hash]; !held {
				missing = append(missing, file)
			}
		}
		expected[file.hash] = true
	}
	if request.Clean || s.cacheEngine != request.Engine {
		s.cache, s.cacheEngine = nil, ""
		s.resetWorkspace()
	}
	cacheCtx, cancelCache := context.WithCancel(ctx)
	defer cancelCache()
	var cacheWait sync.WaitGroup
	switch {
	case s.cacheEngine != "":
		timing.ArchiveStatus = "warm"
	case request.Clean:
		timing.ArchiveStatus = "missing"
	default:
		cacheWait.Go(func() {
			s.restoreCache(cacheCtx, cacheKey(request.ProjectID, request.Engine), request.Engine, artifacts, timing)
		})
	}
	preamble, err := s.downloadFinding(ctx, files, missing, sources, lookup)
	if err != nil {
		cancelCache()
		cacheWait.Wait()
		return nil, nil, err
	}
	cacheWait.Wait()
	s.keepBlobs(expected)
	paths := make(map[string]string, len(files))
	for _, file := range files {
		paths[file.path] = s.blobs[file.hash].path
	}
	return paths, preamble, nil
}

// hydrate downloads missing source blobs and restores the engine's build cache
// for a best-effort pre-warm request without touching the run directory.
func (s *slot) hydrate(ctx context.Context, projectID, engine string, files []savedFile, sources, artifacts objects, lookup preambleLookup) error {
	if len(files) > maxSourceFiles {
		return nil
	}
	var size int64
	for _, file := range files {
		if !sourcePath(file.path) {
			return nil
		}
		size += file.size
	}
	if size >= maxProjectBytes {
		return nil
	}
	s.dropChangedBlobs()
	expected := make(map[string]bool, len(files))
	var missing []savedFile
	for _, file := range files {
		if !expected[file.hash] {
			if _, held := s.blobs[file.hash]; !held {
				missing = append(missing, file)
			}
		}
		expected[file.hash] = true
	}
	cacheCtx, cancelCache := context.WithCancel(ctx)
	defer cancelCache()
	var cacheWait sync.WaitGroup
	if engine != "" && s.cacheEngine != engine {
		s.cache, s.cacheEngine = nil, ""
		s.resetWorkspace()
		var timing engineTiming
		cacheWait.Go(func() {
			s.restoreCache(cacheCtx, cacheKey(projectID, engine), engine, artifacts, &timing)
		})
	}
	preamble, err := s.downloadFinding(ctx, files, missing, sources, lookup)
	if err != nil {
		cancelCache()
		cacheWait.Wait()
		return err
	}
	preamble()
	cacheWait.Wait()
	s.keepBlobs(expected)
	return nil
}

// Storage requests one compile keeps in flight. Six was a Workers limit; Cloud
// Run has none, and a warm compile's storage time is mostly round trips.
const storageConcurrency = 16

func (s *slot) download(ctx context.Context, files []savedFile, sources objects, arrived *arrivals) error {
	var (
		mu      sync.Mutex
		failure error
		wait    sync.WaitGroup
		limit   = make(chan struct{}, storageConcurrency)
	)
	for _, file := range files {
		wait.Go(func() {
			limit <- struct{}{}
			defer func() { <-limit }()
			body, err := s.openSource(ctx, file, sources)
			if err == nil {
				err = s.storeBlob(&mu, file.hash, io.LimitReader(body, maxProjectBytes))
				_ = body.Close()
			}
			if err == nil {
				arrived.arrive(file.hash, filepath.Join(s.dir, "blobs", file.hash))
			}
			if err != nil {
				mu.Lock()
				failure = firstError(failure, err)
				mu.Unlock()
			}
		})
	}
	wait.Wait()
	return failure
}

func firstError(first, next error) error {
	if first != nil {
		return first
	}
	return next
}

func (s *slot) openSource(ctx context.Context, file savedFile, sources objects) (io.ReadCloser, error) {
	if file.key == "" {
		return io.NopCloser(strings.NewReader("")), nil
	}
	body, _, err := sources.get(ctx, file.key)
	if errors.Is(err, errNotFound) {
		return nil, &httpError{status: 422, message: "The saved file " + file.path + " is missing from storage"}
	}
	return body, err
}

// restoreCache reads a build cache. A missing or bad one costs a cold compile,
// never a failed one.
func (s *slot) restoreCache(ctx context.Context, key, engine string, artifacts objects, timing *engineTiming) {
	started := time.Now()
	body, size, err := artifacts.get(ctx, key)
	timing.ArchiveFetchMs = elapsedMs(started)
	if errors.Is(err, errNotFound) {
		timing.ArchiveStatus = "missing"
		return
	}
	if err != nil {
		timing.ArchiveStatus = "unavailable"
		return
	}
	defer body.Close()
	started = time.Now()
	timing.ArchiveBytes = size
	restored, err := unpackCache(io.LimitReader(body, maxCacheArchiveBytes), engine)
	if err != nil {
		timing.ArchiveStatus = "invalid"
		return
	}
	s.cache, s.cacheEngine = restored, engine
	timing.ArchiveStatus = "restored"
	timing.ArchiveUnpackMs = elapsedMs(started)
}

// downloadFinding downloads the missing sources. With a lookup, it reads the
// preamble as soon as the files it needs are in, and fetches its format while
// the rest still download. The returned function waits for the lookup.
func (s *slot) downloadFinding(ctx context.Context, files, missing []savedFile, sources objects, lookup preambleLookup) (func() *preambleInfo, error) {
	if lookup == nil {
		return func() *preambleInfo { return nil }, s.download(ctx, missing, sources, nil)
	}
	arrived := &arrivals{paths: make(map[string]string, len(s.blobs))}
	arrived.cond.L = &arrived.mu
	for hash, held := range s.blobs {
		arrived.paths[hash] = held.path
	}
	hashes := make(map[string]string, len(files))
	for _, file := range files {
		hashes[file.path] = file.hash
	}
	var info *preambleInfo
	found := make(chan struct{})
	go func() {
		defer close(found)
		info = lookup(ctx, preambleSources{hashes: hashes, read: func(path string) ([]byte, error) {
			hash, ok := hashes[path]
			if !ok {
				return nil, errors.New("not a project source")
			}
			return arrived.read(hash)
		}})
	}()
	err := s.download(ctx, missing, sources, arrived)
	arrived.finish()
	wait := func() *preambleInfo {
		<-found
		return info
	}
	if err != nil {
		wait()
		return nil, err
	}
	return wait, nil
}

// arrivals is where each source is once it is stored, by hash.
type arrivals struct {
	mu    sync.Mutex
	cond  sync.Cond
	paths map[string]string
	done  bool
}

func (a *arrivals) arrive(hash, path string) {
	if a == nil {
		return
	}
	a.mu.Lock()
	a.paths[hash] = path
	a.mu.Unlock()
	a.cond.Broadcast()
}

// finish wakes readers of sources that will not arrive.
func (a *arrivals) finish() {
	a.mu.Lock()
	a.done = true
	a.mu.Unlock()
	a.cond.Broadcast()
}

// read waits for a source and reads it.
func (a *arrivals) read(hash string) ([]byte, error) {
	a.mu.Lock()
	for a.paths[hash] == "" && !a.done {
		a.cond.Wait()
	}
	path := a.paths[hash]
	a.mu.Unlock()
	if path == "" {
		return nil, errors.New("source did not download")
	}
	return os.ReadFile(path)
}
