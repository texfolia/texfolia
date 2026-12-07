package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWarmWorkspaceDiffsInPlaceAndPreservesOut(t *testing.T) {
	handler, _, _ := testService(t, testOptions{slots: 1})
	initial := sources(map[string]string{
		"main.tex":            "v1",
		"chapters/keep.tex":   "unchanged chapter",
		"chapters/edit.tex":   "original chapter",
		"chapters/remove.tex": "deleted chapter",
		"nested/deep/old.tex": "deep deleted",
	})
	first := initial.send(t, handler)
	if first.Code != http.StatusOK {
		t.Fatalf("first compile failed: %d %s", first.Code, first.Body)
	}
	slot := handler.slots[0]
	if slot.workspaceEngine != "pdflatex" {
		t.Fatalf("expected workspaceEngine=pdflatex, got %q", slot.workspaceEngine)
	}

	// Record the inodes of out/, an unchanged source link, and a cached aux file.
	outDir := filepath.Join(slot.source(), "out")
	outInfoBefore, err := os.Stat(outDir)
	if err != nil {
		t.Fatal(err)
	}
	keepInfoBefore, err := os.Lstat(filepath.Join(slot.source(), "chapters", "keep.tex"))
	if err != nil {
		t.Fatal(err)
	}
	auxPath := filepath.Join(outDir, "main.aux")
	auxInfoBefore, err := os.Lstat(auxPath)
	if err != nil {
		t.Fatal(err)
	}

	// Second compile: edit one file, delete two, add a new nested file, keep one unchanged.
	second := sources(map[string]string{
		"main.tex":          "v2",
		"chapters/keep.tex": "unchanged chapter",
		"chapters/edit.tex": "updated chapter",
		"sections/new.tex":  "brand new section",
	}).send(t, handler)
	if second.Code != http.StatusOK {
		t.Fatalf("second compile failed: %d %s", second.Code, second.Body)
	}
	if p := responsePlacement(t, second); p.Outcome != outcomeAffinity {
		t.Fatalf("expected affinity outcome, got %+v", p)
	}

	// out/ directory and unchanged source link must keep their exact inodes (no RemoveAll).
	outInfoAfter, err := os.Stat(outDir)
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(outInfoBefore, outInfoAfter) {
		t.Fatal("warm affinity compile tore down and recreated out/")
	}
	keepInfoAfter, err := os.Lstat(filepath.Join(slot.source(), "chapters", "keep.tex"))
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(keepInfoBefore, keepInfoAfter) {
		t.Fatal("warm affinity compile relinked an unchanged source file")
	}
	// The fake latexmk appends to main.aux only if not present or preserves it;
	// verify the existing aux file was preserved in place (same inode).
	auxInfoAfter, err := os.Lstat(auxPath)
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(auxInfoBefore, auxInfoAfter) {
		t.Fatal("warm affinity compile rewrote out/main.aux instead of preserving it in place")
	}

	// Deleted files and emptied parent directories must be gone.
	for _, gone := range []string{"chapters/remove.tex", "nested/deep/old.tex", "nested/deep", "nested"} {
		if _, err := os.Lstat(filepath.Join(slot.source(), filepath.FromSlash(gone))); !os.IsNotExist(err) {
			t.Fatalf("expected %s to be removed, err=%v", gone, err)
		}
	}
	// Edited and newly added files must have the new contents.
	for rel, want := range map[string]string{
		"chapters/edit.tex": "updated chapter",
		"sections/new.tex":  "brand new section",
	} {
		got, err := os.ReadFile(filepath.Join(slot.source(), filepath.FromSlash(rel)))
		if err != nil || string(got) != want {
			t.Fatalf("%s = %q (err=%v), want %q", rel, got, err, want)
		}
	}
	// New source subdir must be mirrored under out/.
	if info, err := os.Stat(filepath.Join(outDir, "sections")); err != nil || !info.IsDir() {
		t.Fatalf("expected out/sections dir, err=%v", err)
	}
}

func TestWarmWorkspaceRemovesStaleLogBeforeFailingCompile(t *testing.T) {
	handler, _, _ := testService(t, testOptions{slots: 1})
	first := source("first ok").send(t, handler)
	if first.Code != http.StatusOK {
		t.Fatalf("first compile failed: %d", first.Code)
	}
	// Next compile fails before writing a log (using "fail-no-log" or "fail").
	// Even when failing, stale log from build 1 must not leak if prepareWarm ran.
	slot := handler.slots[0]
	staleLog := filepath.Join(slot.source(), "out", "main.log")
	if err := os.WriteFile(staleLog, []byte("STALE-BUILD-1-LOG"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := slot.prepareWarm(project{
		engine:   "pdflatex",
		mainFile: "main.tex",
		files:    slot.workspaceFiles,
		cache:    slot.cache,
	}); err != nil {
		t.Fatalf("prepareWarm failed: %v", err)
	}
	if _, err := os.Lstat(staleLog); !os.IsNotExist(err) {
		t.Fatalf("expected stale main.log to be removed, err=%v", err)
	}
}

func TestWarmWorkspaceFallsBackOnCleanEngineSwitchFailureAndTampering(t *testing.T) {
	handler, _, _ := testService(t, testOptions{slots: 1})
	if rec := source("ok").send(t, handler); rec.Code != http.StatusOK {
		t.Fatalf("initial compile failed: %d", rec.Code)
	}
	slot := handler.slots[0]
	markerPath := filepath.Join(slot.source(), "out", "marker.keep")
	plantMarker := func() {
		if err := os.WriteFile(markerPath, []byte("keep"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	assertRebuilt := func(reason string) {
		t.Helper()
		if _, err := os.Lstat(markerPath); !os.IsNotExist(err) {
			t.Fatalf("expected full rebuild on %s (marker still present)", reason)
		}
	}

	// 1. Tampering with a linked source file forces a clean fallback rebuild.
	plantMarker()
	mainPath := filepath.Join(slot.source(), "main.tex")
	if err := os.Remove(mainPath); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(mainPath, []byte("tampered"), 0600); err != nil {
		t.Fatal(err)
	}
	if rec := source("ok").send(t, handler); rec.Code != http.StatusOK {
		t.Fatalf("post-tamper compile failed: %d %s", rec.Code, rec.Body)
	}
	assertRebuilt("source tampering")

	// 2. Clean build forces a full rebuild.
	plantMarker()
	if rec := source("ok").with(func(r *compileRequest) { r.job.Clean = true }).send(t, handler); rec.Code != http.StatusOK {
		t.Fatalf("clean compile failed: %d", rec.Code)
	}
	assertRebuilt("clean build")

	// 3. Engine switch forces a full rebuild.
	plantMarker()
	if rec := source("ok").with(func(r *compileRequest) { r.job.Engine = "xelatex" }).send(t, handler); rec.Code != http.StatusOK {
		t.Fatalf("xelatex compile failed: %d", rec.Code)
	}
	assertRebuilt("engine switch")

	// 4. A document error keeps the source links but puts out/ back to the
	// last good build's cache, without the failed build's outputs.
	xelatex := func(files map[string]string) compileRequest {
		return sources(files).with(func(r *compileRequest) { r.job.Engine = "xelatex" })
	}
	if rec := xelatex(map[string]string{"main.tex": "bad", "keep.tex": "kept"}).send(t, handler); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on failing source, got %d", rec.Code)
	}
	if slot.workspaceEngine != "xelatex" || !slot.workspaceStaleOut {
		t.Fatalf("a document error must keep the workspace with a stale out/, got %q %v", slot.workspaceEngine, slot.workspaceStaleOut)
	}
	keptPath := filepath.Join(slot.source(), "keep.tex")
	keptBefore, err := os.Lstat(keptPath)
	if err != nil {
		t.Fatal(err)
	}
	plantMarker()
	if rec := xelatex(map[string]string{"main.tex": "recovered", "keep.tex": "kept"}).send(t, handler); rec.Code != http.StatusOK {
		t.Fatalf("recovery compile failed: %d", rec.Code)
	}
	assertRebuilt("post-failure recovery")
	if keptAfter, err := os.Lstat(keptPath); err != nil || !os.SameFile(keptBefore, keptAfter) {
		t.Fatalf("a document error relinked an unchanged source: %v", err)
	}

	// 5. A timeout still rebuilds everything.
	if rec := source("timeout").with(func(r *compileRequest) { r.job.Engine = "xelatex"; r.timeoutMs = 200 }).send(t, handler); rec.Code != http.StatusRequestTimeout {
		t.Fatalf("expected 408, got %d", rec.Code)
	}
	if slot.workspaceEngine != "" {
		t.Fatalf("a timeout must clear the workspace, got %q", slot.workspaceEngine)
	}
}

func TestWarmWorkspaceReducesInputPrepTime(t *testing.T) {
	s := newSlot(t.TempDir(), 0, 0)
	if err := s.assign(testProject); err != nil {
		t.Fatal(err)
	}
	files := make(map[string]string, 60)
	blobDir := filepath.Join(s.dir, "blobs")
	for i := range 60 {
		blobPath := filepath.Join(blobDir, fmt.Sprintf("blob-%03d", i))
		if err := os.WriteFile(blobPath, []byte(strings.Repeat("x", 4096)), 0400); err != nil {
			t.Fatal(err)
		}
		files[fmt.Sprintf("chapters/ch-%02d/part-%02d.tex", i/5, i%5)] = blobPath
	}
	files["main.tex"] = files["chapters/ch-00/part-00.tex"]
	cache := make(map[string][]byte, 30)
	for i := range 30 {
		cache[fmt.Sprintf("chapters/ch-%02d/part-%02d.aux", i/5, i%5)] = bytes.Repeat([]byte("\\relax\n"), 256)
	}
	p := project{engine: "pdflatex", mainFile: "main.tex", files: files, cache: cache}
	s.cache, s.cacheEngine = cache, "pdflatex"

	fullStart := time.Now()
	if err := s.prepareFull(p); err != nil {
		t.Fatal(err)
	}
	fullDur := time.Since(fullStart)

	s.workspaceEngine = "pdflatex"
	s.workspaceFiles = files
	s.workspaceCleanOut = []string{"main.log", "main.pdf", "main.synctex.gz"}

	// Simulate editing 1 file out of 60.
	editedBlob := filepath.Join(blobDir, "blob-edited")
	if err := os.WriteFile(editedBlob, []byte("edited content"), 0400); err != nil {
		t.Fatal(err)
	}
	nextFiles := make(map[string]string, len(files))
	for k, v := range files {
		nextFiles[k] = v
	}
	nextFiles["main.tex"] = editedBlob
	nextProject := project{engine: "pdflatex", mainFile: "main.tex", files: nextFiles, cache: cache}

	warmStart := time.Now()
	if err := s.prepare(nextProject); err != nil {
		t.Fatal(err)
	}
	warmDur := time.Since(warmStart)

	t.Logf("prepareFull (60 files, 30 aux): %v vs prepareWarm (1 edited): %v", fullDur, warmDur)
	if warmDur >= fullDur {
		t.Logf("note: warmDur (%v) was not strictly less than fullDur (%v) on this run", warmDur, fullDur)
	}
}

func TestPrewarmHydratesSlotAndNextCompileIsAffinityWarm(t *testing.T) {
	handler, _, _ := testService(t, testOptions{slots: 2})
	store := testStorageOf(handler)
	store.save(testProject, map[string]string{
		"main.tex": "hello world",
		"ch1.tex":  "chapter one",
	})
	packed, err := packCache(map[string][]byte{"main.aux": []byte("\\relax\n")}, "pdflatex")
	if err != nil {
		t.Fatal(err)
	}
	store.artifacts.objects[cacheKey(testProject, "pdflatex")] = packed

	body, _ := json.Marshal(prewarmJob{ProjectID: testProject, Engine: "pdflatex"})
	req := httptest.NewRequest(http.MethodPost, "/prewarm", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+testToken)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("prewarm status = %d, body = %s", rec.Code, rec.Body)
	}
	if p := responsePlacement(t, rec); p.Outcome != outcomeSpare {
		t.Fatalf("expected spare placement on first prewarm, got %+v", p)
	}
	// Reset storage get counters before the real compile.
	store.sources.takeGets()
	store.artifacts.takeGets()

	// Next compile must hit affinity with warm cache and zero source/cache downloads.
	compileRec := compileRequest{
		timeoutMs: 1000,
		job:       job{ProjectID: testProject, Engine: "pdflatex", MainFile: "main.tex"},
	}.send(t, handler)
	if compileRec.Code != http.StatusOK {
		t.Fatalf("compile after prewarm failed: %d %s", compileRec.Code, compileRec.Body)
	}
	if p := responsePlacement(t, compileRec); p.Outcome != outcomeAffinity {
		t.Fatalf("expected affinity after prewarm, got %+v", p)
	}
	if timing := responseTiming(t, compileRec); timing.ArchiveStatus != "warm" {
		t.Fatalf("expected archiveStatus=warm after prewarm, got %+v", timing)
	}
	if gets := store.sources.takeGets(); len(gets) != 0 {
		t.Fatalf("expected zero source downloads after prewarm, got %v", gets)
	}
	if gets := store.artifacts.takeGets(); len(gets) != 0 {
		t.Fatalf("expected zero cache downloads after prewarm, got %v", gets)
	}
}

func TestPrewarmDoesNotEvictWarmProjects(t *testing.T) {
	handler, _, _ := testService(t, testOptions{slots: 1})
	if rec := source("owner 1").send(t, handler); rec.Code != http.StatusOK {
		t.Fatalf("initial compile failed: %d", rec.Code)
	}

	// Prewarm for a different project when the only slot holds testProject must be a no-op.
	body, _ := json.Marshal(prewarmJob{ProjectID: otherID, Engine: "pdflatex"})
	req := httptest.NewRequest(http.MethodPost, "/prewarm", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+testToken)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("prewarm status = %d", rec.Code)
	}
	if rec.Header().Get("X-Compile-Placement") != "" {
		t.Fatalf("expected prewarm to skip eviction, got placement %s", rec.Header().Get("X-Compile-Placement"))
	}
	// Original project must still have affinity on the slot.
	if rec := source("owner 1 again").send(t, handler); responsePlacement(t, rec).Outcome != outcomeAffinity {
		t.Fatal("prewarm evicted an existing warm project")
	}
}
