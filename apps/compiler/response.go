package main

import (
	"archive/tar"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"

	"github.com/texfolia/texfolia/apps/compiler/internal/latexlog"
)

// artifactFile is one output the compiler saved to storage.
type artifactFile struct {
	Path      string `json:"path"`
	Key       string `json:"key"`
	SizeBytes int64  `json:"sizeBytes"`
}

// The result.json entry. It comes once the PDF, log and SyncTeX are saved;
// the auxiliary outputs it lists are saved just after.
type resultEntry struct {
	Error    string `json:"error,omitempty"`
	ExitCode *int   `json:"exitCode,omitempty"`
	// The log, cut to maxLogBytes, and what's in the whole of it.
	Log         string          `json:"log"`
	Diagnostics json.RawMessage `json:"diagnostics"`
	// What the diagnostics limit left out, counted by kind.
	OmittedDiagnostics map[string]int `json:"omittedDiagnostics,omitempty"`
	PDF                string         `json:"pdf,omitempty"`
	// The PDF's SHA-256 in lowercase hex, hashed as it streamed.
	PDFSha256        string         `json:"pdfSha256,omitempty"`
	PassMode         string         `json:"passMode,omitempty"`
	NeedsConvergence bool           `json:"needsConvergence,omitempty"`
	Files            []artifactFile `json:"files"`
	// Here rather than in a header, so the PDF need not wait for it.
	Timing *engineTiming `json:"timing,omitempty"`
}

// entry is the result.json entry for a build's log.
func (b buildLog) entry() resultEntry {
	return resultEntry{
		Log:                b.log,
		Diagnostics:        latexlog.AppendJSON(nil, b.diagnostics),
		OmittedDiagnostics: b.omitted,
	}
}

// Entry names stay short and ASCII, so every reader can use plain ustar.
type responseArchive struct {
	http http.ResponseWriter
	tar  *tar.Writer
	err  error
}

func newResponseArchive(w http.ResponseWriter, status int) *responseArchive {
	w.Header().Set("Content-Type", "application/x-tar")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	return &responseArchive{http: w, tar: tar.NewWriter(w)}
}

func (a *responseArchive) copy(name string, size int64, content io.Reader) {
	if a.err != nil {
		return
	}
	a.err = a.tar.WriteHeader(&tar.Header{Name: name, Mode: 0600, Size: size, Typeflag: tar.TypeReg, Format: tar.FormatUSTAR})
	if a.err == nil {
		_, a.err = io.Copy(a.tar, content)
	}
}

func (a *responseArchive) write(name string, content []byte) {
	if a.err != nil {
		return
	}
	a.err = a.tar.WriteHeader(&tar.Header{Name: name, Mode: 0600, Size: int64(len(content)), Typeflag: tar.TypeReg, Format: tar.FormatUSTAR})
	if a.err == nil {
		_, a.err = a.tar.Write(content)
	}
}

func rawLogReader(log []string) (io.Reader, int64) {
	var size int64
	var parts []io.Reader
	for _, part := range log {
		if part == "" {
			continue
		}
		if size > 0 {
			parts = append(parts, strings.NewReader("\n"))
			size++
		}
		parts = append(parts, strings.NewReader(part))
		size += int64(len(part))
	}
	return io.MultiReader(parts...), size
}

func (a *responseArchive) result(entry resultEntry) {
	encoded, err := json.Marshal(entry)
	if err != nil && a.err == nil {
		a.err = err
	}
	a.write("result.json", encoded)
}

func (a *responseArchive) flush() {
	if a.err == nil {
		a.err = a.tar.Flush()
	}
	if flusher, ok := a.http.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (a *responseArchive) close() {
	if a.err == nil {
		a.err = a.tar.Close()
	}
	if flusher, ok := a.http.(http.Flusher); ok {
		flusher.Flush()
	}
	if a.err != nil {
		log.Printf("Sending compilation result failed: %v", a.err)
	}
}

// setTiming reports timing in a header, for answers with no result.json.
func setTiming(w http.ResponseWriter, timing *engineTiming) {
	if encoded, err := json.Marshal(timing); err == nil {
		w.Header().Set("X-Compile-Timing", string(encoded))
	}
}

// writeFailure answers with a result archive when the compile itself failed,
// and with a JSON error when the request could not run.
func writeFailure(w http.ResponseWriter, err error) {
	writeCompileFailure(w, err, nil)
}

func writeCompileFailure(w http.ResponseWriter, err error, timing *engineTiming) {
	failure := &httpError{status: 500, message: "Compilation service failed", code: "internal"}
	if !errors.As(err, &failure) {
		log.Printf("Compilation failed: %v", err)
	}
	switch failure.status {
	case http.StatusRequestTimeout, http.StatusRequestEntityTooLarge, http.StatusUnprocessableEntity:
		archive := newResponseArchive(w, failure.status)
		entry := failure.entry()
		entry.Error = failure.message
		entry.ExitCode = failure.exitCode
		entry.Files = append([]artifactFile{}, failure.files...)
		entry.Timing = timing
		archive.result(entry)
		archive.close()
		return
	}
	code := failure.code
	if code == "" {
		code = "invalid"
	}
	if timing != nil {
		setTiming(w, timing)
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	if failure.status == http.StatusServiceUnavailable {
		w.Header().Set("Retry-After", "1")
	}
	w.WriteHeader(failure.status)
	_ = json.NewEncoder(w).Encode(struct {
		Error string `json:"error"`
		Code  string `json:"code"`
	}{failure.message, code})
}

func writeInlineCompileFailure(w http.ResponseWriter, failure *httpError, timing *engineTiming) {
	body, size := rawLogReader(failure.rawLog)
	if size == 0 {
		writeCompileFailure(w, failure, timing)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	w.Header().Set("Cache-Control", "no-store")
	if failure.exitCode != nil {
		w.Header().Set("X-Compile-Exit-Code", strconv.Itoa(*failure.exitCode))
	}
	setTiming(w, timing)
	w.WriteHeader(failure.status)
	if _, err := io.Copy(w, body); err != nil {
		log.Printf("Sending compile log failed: %v", err)
	}
}

func respondInline(w http.ResponseWriter, result *result, timing *engineTiming) {
	defer result.close()
	stat, err := result.pdf.Stat()
	if err != nil {
		writeCompileFailure(w, err, timing)
		return
	}
	transcript, err := transcript(result.source, "out/"+strings.TrimSuffix(result.pdfName, ".pdf")+".log")
	if err != nil {
		writeCompileFailure(w, err, timing)
		return
	}
	archive := newResponseArchive(w, http.StatusOK)
	archive.copy("output.pdf", stat.Size(), result.pdf)
	if log, size := rawLogReader(append(result.console, transcript)); size > 0 {
		archive.copy("output.log", size, log)
	}
	code := 0
	archive.result(resultEntry{PDF: result.pdfName, Files: []artifactFile{}, Diagnostics: json.RawMessage("[]"), ExitCode: &code, Timing: timing})
	archive.close()
}

// respond sends a successful build. The PDF streams the moment TeX is done,
// while the slot reads the rest of what the build left. result.json follows
// once the PDF, log and SyncTeX are saved: what a viewer needs. The auxiliary
// outputs and the build cache are then saved from memory, without the slot.
// The slot is released as soon as no preamble format is dumping in it, so the
// project's next compile finds it warm, and the format is saved after.
func (s *service) respond(ctx context.Context, w http.ResponseWriter, slot *slot, result *result, request *job, compileID string, timing *engineTiming, release func()) {
	defer result.close()
	key := func(path string) string { return buildKey(request.ProjectID, compileID, path) }
	saveFile := func(path string) (artifactFile, error) {
		file, err := openRegular(result.source, "out/"+path)
		if err != nil {
			return artifactFile{}, err
		}
		defer file.Close()
		stat, err := file.Stat()
		if err != nil {
			return artifactFile{}, err
		}
		return artifactFile{Path: path, Key: key(path), SizeBytes: stat.Size()}, s.artifacts.put(ctx, key(path), file, stat.Size())
	}
	stat, err := result.pdf.Stat()
	if err != nil {
		writeCompileFailure(w, err, timing)
		return
	}
	inspected := make(chan error, 1)
	go func() { inspected <- result.inspect() }()
	type savedPDF struct {
		file artifactFile
		err  error
	}
	pdfSaved := make(chan savedPDF, 1)
	go func() {
		file, err := saveFile(result.pdfName)
		pdfSaved <- savedPDF{file, err}
	}()
	archive := newResponseArchive(w, http.StatusOK)
	pdfHash := sha256.New()
	archive.copy("output.pdf", stat.Size(), io.TeeReader(result.pdf, pdfHash))
	archive.flush()
	// The response has started; from here a truncated archive marks it failed.
	abort := func(what string, err error) {
		log.Printf("%s failed: %v", what, err)
		panic(http.ErrAbortHandler)
	}
	if err := <-inspected; err != nil {
		<-pdfSaved
		abort("Reading compilation output", err)
	}
	cache, cacheErr := resultCache(result)
	if cacheErr != nil {
		log.Printf("Reading the build cache failed: %v", cacheErr)
	}
	// Everything cacheable is in memory now and can be saved after release;
	// without a cache, every output is saved first, as from disk.
	var now, later []string
	for _, path := range result.artifacts {
		switch {
		case path == result.pdfName:
		case cacheErr == nil && cacheable(path):
			later = append(later, path)
		default:
			now = append(now, path)
		}
	}
	savedNow, err := saveAll(now, saveFile)
	pdf := <-pdfSaved
	if err = errors.Join(err, pdf.err); err != nil {
		abort("Saving compilation output", err)
	}
	listed := make(map[string]artifactFile, len(result.artifacts))
	listed[pdf.file.Path] = pdf.file
	for _, file := range savedNow {
		listed[file.Path] = file
	}
	for _, path := range later {
		listed[path] = artifactFile{Path: path, Key: key(path), SizeBytes: int64(len(cache[path]))}
	}
	files := make([]artifactFile, 0, len(result.artifacts))
	for _, path := range result.artifacts {
		files = append(files, listed[path])
	}
	entry := result.entry()
	entry.PDF, entry.Files = result.pdfName, files
	entry.PDFSha256 = hex.EncodeToString(pdfHash.Sum(nil))
	entry.PassMode, entry.NeedsConvergence = result.passMode, result.needsConvergence
	entry.Timing = timing
	archive.result(entry)
	// The client may stop reading at TAR EOF, so send it before any more work.
	archive.close()

	var writeCache func(func() error) error
	if cacheErr == nil {
		slot.cache, slot.cacheEngine = cache, result.engine
		writeCache = s.cacheWrites.claim(cacheKey(request.ProjectID, request.Engine))
	}
	// The handler stays until these are saved, so Cloud Run keeps its CPU.
	background, cancel := context.WithTimeout(context.WithoutCancel(ctx), responseTimeout)
	defer cancel()
	var wait sync.WaitGroup
	wait.Go(func() {
		if _, err := saveAll(later, func(path string) (artifactFile, error) {
			content := cache[path]
			return artifactFile{}, s.artifacts.put(background, key(path), bytes.NewReader(content), int64(len(content)))
		}); err != nil {
			log.Printf("Saving auxiliary outputs failed: %v", err)
		}
	})
	if writeCache != nil {
		wait.Go(func() {
			if err := writeCache(func() error {
				packed, err := packCache(cache, result.engine)
				if err != nil {
					return err
				}
				return s.artifacts.put(background, cacheKey(request.ProjectID, request.Engine), bytes.NewReader(packed), int64(len(packed)))
			}); err != nil {
				log.Printf("Saving the build cache failed: %v", err)
			}
		})
	}
	// A format dumping after a fast pass holds the slot until it is done;
	// the saves above need no slot and run meanwhile.
	result.close()
	builtFmt := result.builtFmt
	if dump := result.fmtBuild; dump != nil {
		builtFmt = dump.built
		timing.PreambleBuildMs = dump.buildMs
	}
	release()
	if built := builtFmt; built != nil {
		wait.Go(func() {
			compressed, err := compressFmt(built.data)
			if err != nil {
				log.Printf("Compressing the preamble format failed: %v", err)
				return
			}
			if err := s.artifacts.put(background, fmtCacheKey(built.engine, built.hash), bytes.NewReader(compressed), int64(len(compressed))); err != nil {
				log.Printf("Saving the preamble format failed: %v", err)
			}
		})
	}
	wait.Wait()
}

// saveAll saves outputs a few at a time, in the order they are listed.
func saveAll(paths []string, save func(string) (artifactFile, error)) ([]artifactFile, error) {
	files := make([]artifactFile, len(paths))
	errs := make([]error, len(paths))
	limit := make(chan struct{}, storageConcurrency)
	var wait sync.WaitGroup
	for index, path := range paths {
		wait.Go(func() {
			limit <- struct{}{}
			defer func() { <-limit }()
			files[index], errs[index] = save(path)
		})
	}
	wait.Wait()
	return files, errors.Join(errs...)
}

// latestWrites saves one key's newest version last. Builds of one project can
// now overlap in their saving, and an older cache must not land over a newer.
type latestWrites struct {
	mu   sync.Mutex
	keys map[string]*latestWrite
}

type latestWrite struct {
	writing sync.Mutex
	latest  uint64
	claims  int
}

// claim takes the next version of key, in the order claims are made. Call the
// returned function exactly once: it writes unless a newer version was
// claimed meanwhile, and never alongside another write of the key.
func (l *latestWrites) claim(key string) func(write func() error) error {
	l.mu.Lock()
	if l.keys == nil {
		l.keys = map[string]*latestWrite{}
	}
	entry := l.keys[key]
	if entry == nil {
		entry = &latestWrite{}
		l.keys[key] = entry
	}
	entry.latest++
	entry.claims++
	version := entry.latest
	l.mu.Unlock()
	return func(write func() error) error {
		entry.writing.Lock()
		l.mu.Lock()
		current := entry.latest == version
		l.mu.Unlock()
		var err error
		if current {
			err = write()
		}
		entry.writing.Unlock()
		l.mu.Lock()
		if entry.claims--; entry.claims == 0 {
			delete(l.keys, key)
		}
		l.mu.Unlock()
		return err
	}
}
