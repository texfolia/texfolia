package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

// Room for a list of 200 sources at the longest paths.
const maxJobBytes = 512 * 1024

// The body of POST /compile. The compiler reads the sources the app saved.
type job struct {
	ProjectID string `json:"projectId"`
	Engine    string `json:"engine"`
	MainFile  string `json:"mainFile"`
	// Ignore the build cache, as after a build that the cache may have broken.
	Clean bool `json:"clean"`
	// Run a single TeX pass reusing cached auxiliary files when available.
	Fast bool `json:"fast"`
	// The saved sources the app read when the build was asked for. Without
	// them the compiler reads the project from Postgres.
	Sources []sourceEntry `json:"sources,omitempty"`
}

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$`)

func parseJob(body io.Reader) (*job, error) {
	invalid := &httpError{status: 400, message: "Invalid compile job"}
	decoder := json.NewDecoder(io.LimitReader(body, maxJobBytes))
	decoder.DisallowUnknownFields()
	var parsed job
	if decoder.Decode(&parsed) != nil || !uuidPattern.MatchString(parsed.ProjectID) {
		return nil, invalid
	}
	if _, known := engines[parsed.Engine]; !known {
		return nil, &httpError{status: 400, message: "Unknown engine"}
	}
	if !sourcePath(parsed.MainFile) || !strings.HasSuffix(parsed.MainFile, ".tex") {
		return nil, &httpError{status: 400, message: "Invalid main file"}
	}
	return &parsed, nil
}

// The body of POST /prewarm. Hydrates a slot's blobs and build cache without
// running TeX.
type prewarmJob struct {
	ProjectID string `json:"projectId"`
	Engine    string `json:"engine,omitempty"`
}

func parsePrewarmJob(body io.Reader) (*prewarmJob, error) {
	invalid := &httpError{status: 400, message: "Invalid prewarm job"}
	decoder := json.NewDecoder(io.LimitReader(body, maxJobBytes))
	decoder.DisallowUnknownFields()
	var parsed prewarmJob
	if decoder.Decode(&parsed) != nil || !uuidPattern.MatchString(parsed.ProjectID) {
		return nil, invalid
	}
	if parsed.Engine != "" {
		if _, known := engines[parsed.Engine]; !known {
			return nil, &httpError{status: 400, message: "Unknown engine"}
		}
	}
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
		return &httpError{status: 422, message: "Projects can have at most 200 files"}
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
func (s *slot) fetch(ctx context.Context, request *job, files []savedFile, sources, artifacts objects, timing *engineTiming) (map[string]string, error) {
	if err := checkFiles(request.MainFile, files); err != nil {
		return nil, err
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
	if err := s.download(ctx, missing, sources); err != nil {
		cancelCache()
		cacheWait.Wait()
		return nil, err
	}
	cacheWait.Wait()
	s.keepBlobs(expected)
	paths := make(map[string]string, len(files))
	for _, file := range files {
		paths[file.path] = s.blobs[file.hash].path
	}
	return paths, nil
}

// hydrate downloads missing source blobs and restores the engine's build cache
// for a best-effort pre-warm request without touching the run directory.
func (s *slot) hydrate(ctx context.Context, projectID, engine string, files []savedFile, sources, artifacts objects) error {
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
	if err := s.download(ctx, missing, sources); err != nil {
		cancelCache()
		cacheWait.Wait()
		return err
	}
	cacheWait.Wait()
	s.keepBlobs(expected)
	return nil
}

// Storage requests one compile keeps in flight. Six was a Workers limit; Cloud
// Run has none, and a warm compile's storage time is mostly round trips.
const storageConcurrency = 16

func (s *slot) download(ctx context.Context, files []savedFile, sources objects) error {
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
