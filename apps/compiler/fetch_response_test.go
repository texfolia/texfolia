package main

import (
	"archive/tar"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

type pipeResponseWriter struct {
	header http.Header
	status int
	writer *io.PipeWriter
}

func (p *pipeResponseWriter) Header() http.Header         { return p.header }
func (p *pipeResponseWriter) WriteHeader(code int)        { p.status = code }
func (p *pipeResponseWriter) Write(b []byte) (int, error) { return p.writer.Write(b) }
func (p *pipeResponseWriter) Flush()                      {}

func TestWriteResultFlushesTarEOFBeforeCacheUpload(t *testing.T) {
	dir := t.TempDir()
	outDir := filepath.Join(dir, "out")
	if err := os.MkdirAll(outDir, 0700); err != nil {
		t.Fatal(err)
	}
	pdfPath := filepath.Join(outDir, "main.pdf")
	if err := os.WriteFile(pdfPath, []byte("%PDF-1.7"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outDir, "main.aux"), []byte("\\relax\n"), 0600); err != nil {
		t.Fatal(err)
	}
	pdfFile, err := os.Open(pdfPath)
	if err != nil {
		t.Fatal(err)
	}
	defer pdfFile.Close()
	source, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer source.Close()

	s := newSlot(t.TempDir(), 0, 0)
	res := &result{
		pdf:       pdfFile,
		pdfName:   "main.pdf",
		engine:    "pdflatex",
		buildLog:  buildLog{log: "ok"},
		source:    source,
		artifacts: []string{"main.pdf", "main.aux"},
	}

	pr, pw := io.Pipe()
	w := &pipeResponseWriter{header: make(http.Header), writer: pw}
	cacheStarted := make(chan struct{})
	releaseCache := make(chan struct{})
	cacheSaved := make(chan []byte, 1)
	done := make(chan struct{})

	go func() {
		defer close(done)
		defer pw.Close()
		s.writeResult(w, res, func(name string) (artifactFile, error) {
			return artifactFile{Path: name, Key: "k/" + name, SizeBytes: 8}, nil
		}, func(packed []byte) error {
			close(cacheStarted)
			<-releaseCache
			cacheSaved <- packed
			return nil
		}, nil)
	}()

	reader := tar.NewReader(pr)
	var names []string
	for {
		hdr, err := reader.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			t.Fatalf("unexpected tar read error: %v", err)
		}
		if _, err := io.Copy(io.Discard, reader); err != nil {
			t.Fatalf("unexpected tar body error: %v", err)
		}
		names = append(names, hdr.Name)
	}
	if len(names) != 2 || names[0] != "output.pdf" || names[1] != "result.json" {
		t.Fatalf("unexpected tar entries: %v", names)
	}

	// TAR EOF must have arrived while saveCache is still blocked.
	select {
	case <-cacheStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("saveCache did not start after TAR EOF")
	}
	select {
	case <-done:
		t.Fatal("writeResult returned before saveCache finished")
	default:
	}

	close(releaseCache)
	select {
	case packed := <-cacheSaved:
		if len(packed) == 0 {
			t.Fatal("expected non-empty packed cache")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("saveCache did not finish")
	}
	<-done
	if s.cacheEngine != "pdflatex" || len(s.cache["main.aux"]) == 0 {
		t.Fatalf("slot cache not updated: engine=%q cache=%v", s.cacheEngine, s.cache)
	}
}

type barrierObjects struct {
	onGet func(ctx context.Context, key string) (io.ReadCloser, int64, error)
}

func (b *barrierObjects) get(ctx context.Context, key string) (io.ReadCloser, int64, error) {
	return b.onGet(ctx, key)
}

func (b *barrierObjects) put(context.Context, string, io.Reader, int64) error {
	return nil
}

func TestFetchOverlapsSourceDownloadAndCacheRestore(t *testing.T) {
	packed, err := packCache(map[string][]byte{"main.aux": []byte("cached")}, "pdflatex")
	if err != nil {
		t.Fatal(err)
	}
	s := newSlot(t.TempDir(), 0, 0)
	if err := s.assign("11111111-1111-1111-1111-111111111111"); err != nil {
		t.Fatal(err)
	}

	sourceEntered := make(chan struct{})
	cacheEntered := make(chan struct{})

	sources := &barrierObjects{
		onGet: func(ctx context.Context, key string) (io.ReadCloser, int64, error) {
			close(sourceEntered)
			select {
			case <-cacheEntered:
			case <-time.After(2 * time.Second):
				return nil, 0, errors.New("cache restore did not overlap with source download")
			}
			body := []byte("\\documentclass{article}")
			return io.NopCloser(bytes.NewReader(body)), int64(len(body)), nil
		},
	}
	artifacts := &barrierObjects{
		onGet: func(ctx context.Context, key string) (io.ReadCloser, int64, error) {
			close(cacheEntered)
			select {
			case <-sourceEntered:
			case <-time.After(2 * time.Second):
				return nil, 0, errors.New("source download did not overlap with cache restore")
			}
			return io.NopCloser(bytes.NewReader(packed)), int64(len(packed)), nil
		},
	}

	var timing engineTiming
	req := &job{
		ProjectID: "11111111-1111-1111-1111-111111111111",
		Engine:    "pdflatex",
		MainFile:  "main.tex",
	}
	body := []byte("\\documentclass{article}")
	sum := sha256.Sum256(body)
	files := []savedFile{{path: "main.tex", key: "sources/main.tex", hash: hex.EncodeToString(sum[:]), size: int64(len(body))}}
	paths, err := s.fetch(context.Background(), req, files, sources, artifacts, &timing)
	if err != nil {
		t.Fatalf("fetch failed: %v", err)
	}
	if paths["main.tex"] == "" {
		t.Fatal("missing main.tex path")
	}
	if timing.ArchiveStatus != "restored" {
		t.Fatalf("expected restored archive status, got %q", timing.ArchiveStatus)
	}
	if string(s.cache["main.aux"]) != "cached" {
		t.Fatalf("expected restored cache, got %v", s.cache)
	}
}
