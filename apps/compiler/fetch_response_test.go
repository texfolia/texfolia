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
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// streamCompile reads a compile's response only up to TAR EOF, as the app
// does, so the handler may still be saving when it returns.
func streamCompile(t *testing.T, url string, request compileRequest) (placement, map[string][]byte) {
	t.Helper()
	response, err := http.DefaultClient.Do(request.http(t, url))
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("compile failed: %d", response.StatusCode)
	}
	var where placement
	if err := json.Unmarshal([]byte(response.Header.Get("X-Compile-Placement")), &where); err != nil {
		t.Fatal(err)
	}
	entries := map[string][]byte{}
	reader := tar.NewReader(response.Body)
	for {
		header, err := reader.Next()
		if errors.Is(err, io.EOF) {
			return where, entries
		}
		if err != nil {
			t.Fatal(err)
		}
		if entries[header.Name], err = io.ReadAll(reader); err != nil {
			t.Fatal(err)
		}
	}
}

// A convergence build or a second save follows the first at once. It must find
// the project's slot free and warm while the first build's cache still saves.
func TestBackToBackCompilesKeepAffinityWhileCacheSaves(t *testing.T) {
	handler, _, _ := testService(t, testOptions{slots: 2, maxQueued: 10})
	store := testStorageOf(handler)
	gate := make(chan struct{})
	saving := make(chan string, 4)
	store.artifacts.setPutGate(func(key string) {
		if strings.Contains(key, "/caches/") {
			saving <- key
			<-gate
		}
	})
	server := httptest.NewServer(handler)
	defer server.Close()
	opened := false
	defer func() {
		if !opened {
			close(gate)
		}
	}()

	store.save(testProject, map[string]string{"main.tex": "v1"})
	first, entries := streamCompile(t, server.URL, source("v1"))
	if !strings.HasSuffix(string(entries["output.pdf"]), "v1") || entries["result.json"] == nil {
		t.Fatalf("unexpected first response: %v", entries)
	}
	select {
	case <-saving:
	case <-time.After(2 * time.Second):
		t.Fatal("the first build's cache never started saving")
	}
	store.save(testProject, map[string]string{"main.tex": "v2"})
	second, entries := streamCompile(t, server.URL, source("v2"))
	if !strings.HasSuffix(string(entries["output.pdf"]), "v2") {
		t.Fatalf("unexpected second response: %v", entries)
	}
	if second.Outcome != outcomeAffinity || second.Container != first.Container {
		t.Fatalf("second compile lost affinity: first %+v, second %+v", first, second)
	}
	opened = true
	close(gate)
}

func TestLatestWritesSkipsOlderAndSerializes(t *testing.T) {
	var writes latestWrites
	var order []int
	first := writes.claim("k")
	second := writes.claim("k")
	if err := first(func() error { order = append(order, 1); return nil }); err != nil {
		t.Fatal(err)
	}
	if err := second(func() error { order = append(order, 2); return nil }); err != nil {
		t.Fatal(err)
	}
	if len(order) != 1 || order[0] != 2 {
		t.Fatalf("an older version was written after a newer was claimed: %v", order)
	}

	// A write in progress finishes before the next starts.
	started, finish := make(chan struct{}), make(chan struct{})
	older := writes.claim("k")
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = older(func() error { close(started); <-finish; return nil })
	}()
	<-started
	newer := writes.claim("k")
	wrote, newerDone := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(newerDone)
		_ = newer(func() error { close(wrote); return nil })
	}()
	select {
	case <-wrote:
		t.Fatal("a newer write overlapped an older one")
	case <-time.After(20 * time.Millisecond):
	}
	close(finish)
	<-done
	<-newerDone
	if len(writes.keys) != 0 {
		t.Fatalf("finished keys were kept: %v", writes.keys)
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
	compiler := &service{sources: sources, artifacts: artifacts}
	cache := cachePreparation{
		projectID: "11111111-1111-1111-1111-111111111111",
		engine:    "pdflatex",
	}
	body := []byte("\\documentclass{article}")
	sum := sha256.Sum256(body)
	files := []savedFile{{path: "main.tex", key: "sources/main.tex", hash: hex.EncodeToString(sum[:]), size: int64(len(body))}}
	preamble, err := compiler.prepareSavedSources(context.Background(), s, files, cache, &timing, nil)
	if err != nil {
		t.Fatalf("fetch failed: %v", err)
	}
	preamble()
	saved, err := os.ReadFile(s.blobs[files[0].hash].path)
	if err != nil || !bytes.Equal(saved, body) {
		t.Fatalf("main.tex was not downloaded: %q, %v", saved, err)
	}
	if timing.ArchiveStatus != "restored" {
		t.Fatalf("expected restored archive status, got %q", timing.ArchiveStatus)
	}
	if string(s.cache["main.aux"]) != "cached" {
		t.Fatalf("expected restored cache, got %v", s.cache)
	}
}

// The PDF, log and SyncTeX are what a viewer needs; result.json must not wait
// for the auxiliary outputs, which are saved from memory just after.
func TestResultDoesNotWaitForAuxiliaryOutputs(t *testing.T) {
	handler, _, _ := testService(t, testOptions{slots: 1, maxQueued: 10})
	store := testStorageOf(handler)
	gate := make(chan struct{})
	store.artifacts.setPutGate(func(key string) {
		if strings.HasSuffix(key, ".aux") {
			<-gate
		}
	})
	server := httptest.NewServer(handler)
	store.save(testProject, map[string]string{"main.tex": "outputs"})
	_, entries := streamCompile(t, server.URL, source("outputs"))
	var entry resultEntry
	if err := json.Unmarshal(entries["result.json"], &entry); err != nil {
		t.Fatal(err)
	}
	keys := map[string]string{}
	for _, file := range entry.Files {
		keys[file.Path] = file.Key
	}
	for _, path := range []string{"main.pdf", "main.log", "main.synctex.gz"} {
		if _, saved := store.artifacts.read(keys[path]); !saved {
			t.Fatalf("%s was not saved before result.json", path)
		}
	}
	if _, saved := store.artifacts.read(keys["main.aux"]); keys["main.aux"] == "" || saved {
		t.Fatalf("main.aux should be listed and still saving: %v", keys)
	}
	if entry.Timing == nil || entry.Timing.CompileMs == nil || entry.Timing.OutputMs == nil {
		t.Fatalf("result.json has no timing: %+v", entry.Timing)
	}
	close(gate)
	server.Close()
	if content, saved := store.artifacts.read(keys["main.aux"]); !saved || string(content) != "aux\n" {
		t.Fatalf("main.aux was never saved: %q", content)
	}
}
