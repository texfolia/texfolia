package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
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

	mu        sync.Mutex
	runs      map[string]*activeRun
	cancelled *cancellations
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

func newService(c config) (*service, error) {
	// Only the mode matters here: sandbox accounts may pass through, not list.
	var box *sandbox
	if c.uidBase > 0 {
		box = &sandbox{}
	}
	if err := box.private(c.workDir); err != nil {
		return nil, err
	}
	identity := make([]byte, 8)
	if _, err := rand.Read(identity); err != nil {
		return nil, err
	}
	s := &service{
		config:    c,
		bootID:    fmt.Sprintf("%x", identity),
		bootMs:    elapsedMs(processStarted),
		runs:      map[string]*activeRun{},
		cancelled: &cancellations{ids: map[string]bool{}},
	}
	for index := range c.slots {
		s.slots = append(s.slots, newSlot(c.workDir, index, c.uidBase))
	}
	s.scheduler = newScheduler(s.slots, c.maxQueued)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.health)
	mux.HandleFunc("POST /compile", s.authorized(s.compile))
	mux.HandleFunc("DELETE /compilations/{id}", s.authorized(s.cancel))
	s.Handler = mux
	return s, nil
}

// Close stops every compile and forgets every slot's sources.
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
	return int64(stat.Bavail) * stat.Bsize, nil
}

func (s *service) cancel(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !validToken(id, 64) {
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
	id        string
	affinity  string
	priority  int
	container string
	timeout   time.Duration
}

func validToken(value string, maximum int) bool {
	if value == "" || len(value) > maximum {
		return false
	}
	for _, char := range value {
		if !(char >= 'a' && char <= 'z' || char >= 'A' && char <= 'Z' || char >= '0' && char <= '9' || strings.ContainsRune(":._-", char)) {
			return false
		}
	}
	return true
}

func parseCompileHeaders(headers http.Header) (*compileHeaders, error) {
	invalid := &httpError{status: 400, message: "Invalid compile headers"}
	parsed := &compileHeaders{id: headers.Get("X-Compile-Id"), affinity: headers.Get("X-Compile-Affinity"), container: headers.Get("X-Compile-Container")}
	if !validToken(parsed.id, 64) || !validToken(parsed.affinity, 128) || parsed.container != "" && !validToken(parsed.container, 128) {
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

// container names one slot of this process, so a caller can tell whether its
// next compile will find the sources it left there.
func (s *service) container(index int) string {
	return s.bootID + "." + strconv.Itoa(index)
}

func (s *service) holds(container, affinity string) bool {
	boot, index, found := strings.Cut(container, ".")
	slot, err := strconv.Atoi(index)
	return found && err == nil && boot == s.bootID && s.scheduler.holds(slot, affinity)
}

func (s *service) compile(w http.ResponseWriter, r *http.Request) {
	// Each phase has its own limit. The response's starts when it does.
	control := http.NewResponseController(w)
	_ = control.SetReadDeadline(time.Now().Add(s.config.queueWait + receiveTimeout))
	_ = control.SetWriteDeadline(time.Time{})
	headers, err := parseCompileHeaders(r.Header)
	if err != nil {
		writeFailure(w, err)
		return
	}
	contentType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || contentType != "application/x-tar" {
		writeFailure(w, &httpError{status: 415, message: "Expected application/x-tar"})
		return
	}
	// The caller sends only what changed. Elsewhere it must send everything.
	if headers.container != "" && !s.holds(headers.container, headers.affinity) {
		writeFailure(w, &httpError{status: 409, message: "Source resync required", code: "resync"})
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
	slot, outcome, err := s.scheduler.acquire(waiting, headers.affinity, headers.priority)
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
	defer s.scheduler.release(slot)
	_ = control.SetReadDeadline(time.Now().Add(receiveTimeout))
	if encoded, err := json.Marshal(placement{Container: s.container(slot.index), Outcome: outcome, WaitMs: *elapsedMs(queued)}); err == nil {
		w.Header().Set("X-Compile-Placement", string(encoded))
	}
	timing := engineTiming{Engine: "unknown", Temperature: "cold", ContainerBootID: s.bootID, BootMs: s.bootMs}
	if s.warmed.Swap(true) {
		timing.Temperature = "warm"
	}
	defer func() {
		slog.New(slog.NewJSONHandler(os.Stdout, nil)).Info("compile_engine",
			"event", "compile_engine", "telemetryVersion", 2, "compileId", headers.id, "slot", slot.index, "outcome", outcome, "timing", timing)
	}()
	result, preview, err := s.run(ctx, w, r, slot, headers, &timing)
	_ = control.SetWriteDeadline(time.Now().Add(responseTimeout))
	setTiming(w, &timing)
	if err != nil {
		if ctx.Err() != nil {
			err = errCancelled
		}
		writeFailure(w, err)
		return
	}
	defer result.close()
	slot.writeResult(w, result, preview)
}

func (s *service) run(ctx context.Context, w http.ResponseWriter, r *http.Request, slot *slot, headers *compileHeaders, timing *engineTiming) (*result, []byte, error) {
	started := time.Now()
	if err := slot.assign(headers.affinity); err != nil {
		return nil, nil, err
	}
	// Unblock a half-received body when the compile is cancelled.
	control := http.NewResponseController(w)
	stopReading := context.AfterFunc(ctx, func() { _ = control.SetReadDeadline(time.Now()) })
	sources, err := slot.receive(http.MaxBytesReader(w, r.Body, maxRequestBytes), timing)
	if !stopReading() {
		// The interrupted read ended this connection's context for good.
		w.Header().Set("Connection", "close")
	}
	if err == nil {
		err = ctx.Err()
	}
	if err != nil {
		return nil, nil, err
	}
	timing.Engine = sources.Engine
	p := project{engine: sources.Engine, mainFile: sources.MainFile, files: make(map[string]string, len(sources.Files)), cache: slot.cache}
	for path, hash := range sources.Files {
		p.files[path] = slot.blobs[hash].path
	}
	timing.CacheUsed = len(p.cache) > 0
	result, err := slot.compile(ctx, p, headers.timeout, timing)
	if timing.InputPrepMs != nil && timing.CompileMs != nil {
		// Input preparation starts with the request body, not with the first link.
		prepared := float64(time.Since(started))/float64(time.Millisecond) - *timing.CompileMs
		if timing.OutputMs != nil {
			prepared -= *timing.OutputMs
		}
		timing.InputPrepMs = &prepared
	}
	if err != nil {
		return nil, nil, err
	}
	if !sources.Preview {
		return result, nil, nil
	}
	preview, err := slot.renderPreview(ctx, result.pdfName)
	if err != nil {
		result.close()
		return nil, nil, err
	}
	return result, preview, nil
}
