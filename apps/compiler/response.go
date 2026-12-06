package main

import (
	"archive/tar"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"sync"

	"github.com/texfolia/texfolia/apps/compiler/internal/latexlog"
)

// artifactFile is one output the compiler saved to storage.
type artifactFile struct {
	Path      string `json:"path"`
	Key       string `json:"key"`
	SizeBytes int64  `json:"sizeBytes"`
}

// The result.json entry. It comes once every file it lists is saved.
type resultEntry struct {
	Error string `json:"error,omitempty"`
	// The log, cut to maxLogBytes, and what's in the whole of it.
	Log         string          `json:"log"`
	Diagnostics json.RawMessage `json:"diagnostics"`
	// What the diagnostics limit left out, counted by kind.
	OmittedDiagnostics map[string]int `json:"omittedDiagnostics,omitempty"`
	PDF                string         `json:"pdf,omitempty"`
	PassMode           string         `json:"passMode,omitempty"`
	NeedsConvergence   bool           `json:"needsConvergence,omitempty"`
	Files              []artifactFile `json:"files"`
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

func setTiming(w http.ResponseWriter, timing *engineTiming) {
	if encoded, err := json.Marshal(timing); err == nil {
		w.Header().Set("X-Compile-Timing", string(encoded))
	}
}

// writeFailure answers with a result archive when the compile itself failed,
// and with a JSON error when the request could not run.
func writeFailure(w http.ResponseWriter, err error) {
	failure := &httpError{status: 500, message: "Compilation service failed", code: "internal"}
	if !errors.As(err, &failure) {
		log.Printf("Compilation failed: %v", err)
	}
	switch failure.status {
	case http.StatusRequestTimeout, http.StatusRequestEntityTooLarge, http.StatusUnprocessableEntity:
		archive := newResponseArchive(w, failure.status)
		entry := failure.entry()
		entry.Error = failure.message
		entry.Files = append([]artifactFile{}, failure.files...)
		archive.result(entry)
		archive.close()
		return
	}
	code := failure.code
	if code == "" {
		code = "invalid"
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

// writeResult sends the PDF first and flushes it, so a viewer can render while
// every output is still being saved. result.json follows once they all are.
func (s *slot) writeResult(w http.ResponseWriter, result *result, save func(path string) (artifactFile, error), saveCache func([]byte) error, saveFmt func(engine, hash string, compressed []byte) error) {
	stat, err := result.pdf.Stat()
	if err != nil {
		writeFailure(w, err)
		return
	}
	saved := make(chan []artifactFile, 1)
	failed := make(chan error, 1)
	go func() {
		files, err := saveAll(result.artifacts, save)
		if err != nil {
			failed <- err
			return
		}
		saved <- files
	}()
	archive := newResponseArchive(w, http.StatusOK)
	archive.copy("output.pdf", stat.Size(), result.pdf)
	archive.flush()
	var files []artifactFile
	select {
	case files = <-saved:
	case err := <-failed:
		// The response has started; a truncated archive marks it as failed.
		log.Printf("Saving compilation output failed: %v", err)
		panic(http.ErrAbortHandler)
	}
	entry := result.entry()
	entry.PDF, entry.Files = result.pdfName, files
	entry.PassMode, entry.NeedsConvergence = result.passMode, result.needsConvergence
	archive.result(entry)
	// Close and flush the TAR EOF blocks immediately so the client's
	// readCompileResponse finishes without waiting for cache compression or
	// upload. Keep the handler alive afterward so Cloud Run retains CPU while
	// packing and uploading the build cache, then release the slot cleanly.
	archive.close()
	cache, err := resultCache(result)
	if err == nil {
		s.cache, s.cacheEngine = cache, result.engine
		var packed []byte
		if packed, err = packCache(cache, result.engine); err == nil {
			err = saveCache(packed)
		}
	}
	if err != nil {
		log.Printf("Saving the build cache failed: %v", err)
	}
	if result.builtFmt != nil && saveFmt != nil {
		if compressed, compErr := compressFmt(result.builtFmt.data); compErr != nil {
			log.Printf("Compressing the preamble format failed: %v", compErr)
		} else if putErr := saveFmt(result.builtFmt.engine, result.builtFmt.hash, compressed); putErr != nil {
			log.Printf("Saving the preamble format failed: %v", putErr)
		}
	}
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
