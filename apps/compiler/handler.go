package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

var processStarted = time.Now()

// Below this, health fails so the platform replaces the instance.
const minFreeBytes = 256 * 1024 * 1024

type service struct {
	http.Handler
	config    config
	slots     []*slot
	scheduler *scheduler
	bootID    string
	bootMs    *float64
	warmed    atomic.Bool

	sources   objects
	artifacts objects

	mu             sync.Mutex
	runs           map[string]*activeRun
	cancelled      *cancellations
	engineReleases map[string]string
	fmt            *fmtStore
	// Build caches, saved after their slot is released.
	cacheWrites latestWrites
}

type activeRun struct {
	cancel context.CancelFunc
	done   chan struct{}
}

// cancellations remembers a cancel that overtakes its compile request.
type cancellations struct {
	ids   map[string]bool
	order []string
}

const maxCancellations = 1024

func (c *cancellations) add(id string) {
	if c.ids[id] {
		return
	}
	// The oldest has had the longest to meet its compile request.
	if len(c.order) >= maxCancellations {
		delete(c.ids, c.order[0])
		c.order = c.order[1:]
	}
	c.ids[id] = true
	c.order = append(c.order, id)
}

func (c *cancellations) take(id string) bool {
	if !c.ids[id] {
		return false
	}
	delete(c.ids, id)
	c.order = slices.DeleteFunc(c.order, func(other string) bool { return other == id })
	return true
}

var errCancelled = &httpError{status: 409, message: "Compilation cancelled", code: "cancelled"}

// storage is where the service reads sources and keeps their builds.
type storage struct {
	sources   objects
	artifacts objects
}

func newService(c config, store storage) (*service, error) {
	if err := serviceDir(c.workDir, c.uidBase > 0); err != nil {
		return nil, err
	}
	formats, err := newFmtStore(filepath.Join(c.workDir, "fmt"), c.uidBase > 0)
	if err != nil {
		return nil, err
	}
	identity := make([]byte, 8)
	if _, err := rand.Read(identity); err != nil {
		return nil, err
	}
	s := &service{
		config:         c,
		sources:        store.sources,
		artifacts:      store.artifacts,
		bootID:         fmt.Sprintf("%x", identity),
		bootMs:         elapsedMs(processStarted),
		runs:           map[string]*activeRun{},
		cancelled:      &cancellations{ids: map[string]bool{}},
		engineReleases: map[string]string{},
		fmt:            formats,
	}
	for index := range c.slots {
		s.slots = append(s.slots, newSlot(c.workDir, index, c.uidBase))
	}
	s.scheduler = newScheduler(s.slots, c.maxQueued)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.health)
	mux.HandleFunc("POST /compile", s.authorized(s.compile))
	mux.HandleFunc("POST /prewarm", s.authorized(s.prewarm))
	mux.HandleFunc("DELETE /compilations/{id}", s.authorized(s.cancel))
	s.Handler = mux
	return s, nil
}

// Close stops every compile and forgets every slot's sources and every format.
func (s *service) Close() error {
	s.mu.Lock()
	for _, run := range s.runs {
		run.cancel()
	}
	s.mu.Unlock()
	s.scheduler.waitIdle()
	var failure error
	for _, slot := range s.slots {
		if err := slot.wipe(); err != nil && failure == nil {
			failure = err
		}
	}
	if err := s.fmt.close(); err != nil && failure == nil {
		failure = err
	}
	return failure
}

func (s *service) authorized(next http.HandlerFunc) http.HandlerFunc {
	expected := []byte("Bearer " + s.config.token)
	return func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), expected) != 1 {
			w.Header().Set("WWW-Authenticate", "Bearer")
			writeFailure(w, &httpError{status: 401, message: "Unauthorized"})
			return
		}
		next(w, r)
	}
}

func (s *service) health(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	free, err := freeBytes(s.config.workDir)
	status := "ready"
	if err != nil || free < minFreeBytes {
		status = "disk"
		w.WriteHeader(http.StatusServiceUnavailable)
	}
	_ = json.NewEncoder(w).Encode(struct {
		Status    string `json:"status"`
		BootID    string `json:"bootId"`
		FreeBytes int64  `json:"freeBytes"`
		Slots     int    `json:"slots"`
		Queued    int    `json:"queued"`
	}{status, s.bootID, free, len(s.slots), s.scheduler.queued()})
}

func freeBytes(path string) (int64, error) {
	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		return 0, err
	}
	return int64(stat.Bavail) * int64(stat.Bsize), nil
}

func (s *service) cancel(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !uuidPattern.MatchString(id) {
		writeFailure(w, &httpError{status: 400, message: "Invalid compile ID"})
		return
	}
	s.mu.Lock()
	running := s.runs[id]
	if running == nil {
		s.cancelled.add(id)
	}
	s.mu.Unlock()
	if running != nil {
		running.cancel()
		select {
		case <-running.done:
		case <-r.Context().Done():
			return
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

// begin registers a compile so that a cancel can find it, waiting or running.
func (s *service) begin(parent context.Context, id string) (context.Context, func(), error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancelled.take(id) {
		return nil, nil, errCancelled
	}
	if s.runs[id] != nil {
		return nil, nil, &httpError{status: 409, message: "This compile is already running"}
	}
	ctx, cancel := context.WithCancel(parent)
	run := &activeRun{cancel: cancel, done: make(chan struct{})}
	s.runs[id] = run
	return ctx, func() {
		cancel()
		s.mu.Lock()
		delete(s.runs, id)
		s.mu.Unlock()
		close(run.done)
	}, nil
}

type compileHeaders struct {
	id       string
	priority int
	timeout  time.Duration
}

func parseCompileHeaders(headers http.Header) (*compileHeaders, error) {
	invalid := &httpError{status: 400, message: "Invalid compile headers"}
	// The ID names the compile's folder in storage, so it is a UUID.
	parsed := &compileHeaders{id: headers.Get("X-Compile-Id")}
	if !uuidPattern.MatchString(parsed.id) {
		return nil, invalid
	}
	if raw := headers.Get("X-Compile-Priority"); raw != "" {
		priority, err := strconv.Atoi(raw)
		if err != nil || priority < 0 || priority > 9 {
			return nil, invalid
		}
		parsed.priority = priority
	}
	timeout, err := strconv.ParseInt(headers.Get("X-Compile-Timeout-Ms"), 10, 64)
	if err != nil || timeout <= 0 || timeout > maxCompileTimeout.Milliseconds() {
		return nil, &httpError{status: 400, message: "Invalid compile timeout"}
	}
	parsed.timeout = time.Duration(timeout) * time.Millisecond
	return parsed, nil
}

func (s *service) compile(w http.ResponseWriter, r *http.Request) {
	// Each phase has its own limit. The response's starts when it does.
	control := http.NewResponseController(w)
	_ = control.SetWriteDeadline(time.Time{})
	headers, err := parseCompileHeaders(r.Header)
	if err != nil {
		writeFailure(w, err)
		return
	}
	contentType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || contentType != "application/json" {
		writeFailure(w, &httpError{status: 415, message: "Expected application/json"})
		return
	}
	request, err := parseJob(r.Body)
	if err != nil {
		writeFailure(w, err)
		return
	}
	ctx, done, err := s.begin(r.Context(), headers.id)
	if err != nil {
		writeFailure(w, err)
		return
	}
	defer done()
	queued := time.Now()
	waiting, stopWaiting := context.WithTimeout(ctx, s.config.queueWait)
	slot, outcome, err := s.scheduler.acquire(waiting, request.ProjectID, headers.priority)
	stopWaiting()
	if err != nil {
		if ctx.Err() != nil {
			err = errCancelled
		} else if errors.Is(err, context.DeadlineExceeded) {
			err = &httpError{status: 503, message: "Compiler busy; retry shortly", code: "unavailable"}
		}
		writeFailure(w, err)
		return
	}
	// The slot goes back as soon as the build's state is in memory, before its
	// outputs are saved; every other way out of the handler releases it here.
	var released sync.Once
	inline := request.InlineSources != nil
	release := func() { released.Do(func() { s.scheduler.release(slot, !inline) }) }
	defer release()
	if encoded, err := json.Marshal(placement{Container: s.bootID + "." + strconv.Itoa(slot.index), Outcome: outcome, WaitMs: *elapsedMs(queued)}); err == nil {
		w.Header().Set("X-Compile-Placement", string(encoded))
	}
	timing := engineTiming{Engine: request.Engine, Temperature: "cold", ContainerBootID: s.bootID, BootMs: s.bootMs}
	if s.warmed.Swap(true) {
		timing.Temperature = "warm"
	}
	defer func() {
		slog.New(slog.NewJSONHandler(os.Stdout, nil)).Info("compile_engine",
			"event", "compile_engine", "telemetryVersion", 2, "compileId", headers.id, "projectId", request.ProjectID,
			"slot", slot.index, "outcome", outcome, "timing", timing)
	}()
	if inline {
		defer func() {
			if err := slot.wipe(); err != nil {
				log.Printf("Removing inline compile workspace failed: %v", err)
			}
		}()
	}
	result, err := s.run(ctx, slot, request, headers.timeout, &timing)
	_ = control.SetWriteDeadline(time.Now().Add(responseTimeout))
	if err != nil {
		if ctx.Err() != nil {
			err = errCancelled
		}
		var failure *httpError
		if errors.As(err, &failure) && inline && len(failure.rawLog) > 0 {
			writeInlineCompileFailure(w, failure, &timing)
			return
		}
		if !inline && errors.As(err, &failure) && failure.logFile != nil {
			content := failure.logFile.content
			key := buildKey(request.ProjectID, headers.id, failure.logFile.path)
			if saveErr := s.artifacts.put(ctx, key, bytes.NewReader(content), int64(len(content))); saveErr == nil {
				failure.files = []artifactFile{{Path: failure.logFile.path, Key: key, SizeBytes: int64(len(content))}}
			} else {
				log.Printf("Saving a failed build's log failed: %v", saveErr)
			}
		}
		writeCompileFailure(w, err, &timing)
		return
	}
	if inline {
		respondInline(w, result, &timing)
		return
	}
	s.respond(ctx, w, slot, result, request, headers.id, &timing, release)
}

func (s *service) run(ctx context.Context, slot *slot, request *job, timeout time.Duration, timing *engineTiming) (*result, error) {
	started := time.Now()
	if request.InlineSources != nil && slot.affinity == request.ProjectID {
		if err := slot.wipe(); err != nil {
			return nil, err
		}
	}
	if err := slot.assign(request.ProjectID); err != nil {
		return nil, err
	}
	if request.InlineSources != nil {
		paths, err := slot.stageInline(ctx, request.InlineSources)
		if err != nil {
			return nil, err
		}
		return slot.compile(ctx, project{
			engine:   request.Engine,
			mainFile: request.MainFile,
			files:    paths,
			clean:    true,
			inline:   true,
		}, timeout, timing)
	}
	if err := checkFiles(request.MainFile, request.files); err != nil {
		return nil, err
	}
	preamble, err := s.prepareSavedSources(ctx, slot, request.files, cachePreparation{
		projectID: request.ProjectID,
		engine:    request.Engine,
		clean:     request.Clean,
	}, timing, s.lookupPreamble(request.Engine, request.MainFile, request.Clean))
	if err != nil {
		return nil, err
	}
	// The compile waits for the preamble once the run directory is laid out.
	defer preamble()
	timing.CacheUsed = hasAuxCache(slot.cache)
	paths := make(map[string]string, len(request.files))
	for _, file := range request.files {
		paths[file.path] = slot.blobs[file.hash].path
	}
	p := project{
		engine:          request.Engine,
		mainFile:        request.MainFile,
		files:           paths,
		cache:           slot.cache,
		clean:           request.Clean,
		fast:            request.Fast && !request.Clean,
		bibDigest:       bibDigest(request.files),
		sourceDateEpoch: request.SourceDateEpoch,
		awaitPreamble:   preamble,
		fmt:             s.fmt,
	}
	result, err := slot.compile(ctx, p, timeout, timing)
	if timing.InputPrepMs != nil && timing.CompileMs != nil {
		// Input preparation includes reading the project from storage.
		prepared := float64(time.Since(started))/float64(time.Millisecond) - *timing.CompileMs
		if timing.OutputMs != nil {
			prepared -= *timing.OutputMs
		}
		timing.InputPrepMs = &prepared
	}
	return result, err
}

func (s *service) engineRelease(engine string) string {
	s.mu.Lock()
	release, ok := s.engineReleases[engine]
	s.mu.Unlock()
	if ok {
		return release
	}
	release = detectTeXLiveRelease(engine)
	s.mu.Lock()
	if existing, exists := s.engineReleases[engine]; exists {
		release = existing
	} else {
		s.engineReleases[engine] = release
	}
	s.mu.Unlock()
	return release
}

// prewarm handles best-effort slot hydration on workspace open. It never queues
// or evicts another project's warm slot, and compilation works without it.
func (s *service) prewarm(w http.ResponseWriter, r *http.Request) {
	contentType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || contentType != "application/json" {
		writeFailure(w, &httpError{status: 415, message: "Expected application/json"})
		return
	}
	request, err := parsePrewarmJob(r.Body)
	if err != nil {
		writeFailure(w, err)
		return
	}
	// The first compile of an engine would otherwise wait for its version.
	if request.Engine != "" {
		var release sync.WaitGroup
		defer release.Wait()
		release.Go(func() { s.engineRelease(request.Engine) })
	}
	w.Header().Set("Cache-Control", "no-store")
	slot, outcome, ok := s.scheduler.tryAcquireForPrewarm(request.ProjectID)
	if !ok {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	defer s.scheduler.release(slot, true)
	if encoded, err := json.Marshal(placement{Container: s.bootID + "." + strconv.Itoa(slot.index), Outcome: outcome, WaitMs: 0}); err == nil {
		w.Header().Set("X-Compile-Placement", string(encoded))
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	if err := slot.assign(request.ProjectID); err != nil {
		log.Printf("Prewarm slot assign failed: %v", err)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if checkFiles("", request.files) != nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	var lookup preambleLookup
	if request.MainFile != "" {
		lookup = s.lookupPreamble(request.Engine, request.MainFile, false)
	}
	var timing engineTiming
	preamble, err := s.prepareSavedSources(ctx, slot, request.files, cachePreparation{
		projectID: request.ProjectID,
		engine:    request.Engine,
	}, &timing, lookup)
	if err != nil {
		log.Printf("Prewarm hydration failed: %v", err)
	} else {
		preamble()
	}
	w.WriteHeader(http.StatusNoContent)
}
