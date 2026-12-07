package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fmtGets(gets []string) []string {
	var found []string
	for _, key := range gets {
		if strings.HasPrefix(key, "fmt/") {
			found = append(found, key)
		}
	}
	return found
}

func pdfOf(t *testing.T, handler *service, rec *httptest.ResponseRecorder) string {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("compile failed: %d %s", rec.Code, rec.Body)
	}
	return string(readResponse(t, handler, bytes.NewReader(rec.Body.Bytes())).entries["output.pdf"])
}

func TestFailedPreambleIsNotDumpedAgain(t *testing.T) {
	counterFile := filepath.Join(t.TempDir(), "ini-count")
	handler, _, _ := testService(t, testOptions{slots: 1})
	installFakeFmtToolchain(t, counterFile)

	doc := "\\documentclass{article}\n\\usepackage{FAIL_INI}\n\\begin{document}\nHello v1\n\\end{document}\n"
	if pdf := pdfOf(t, handler, source(doc).send(t, handler)); !strings.HasPrefix(pdf, "%PDF-1.5 latexmk-standard") {
		t.Fatalf("expected standard fallback, got %q", pdf)
	}
	if got := countLines(t, counterFile); got != 1 {
		t.Fatalf("iniTeX runs = %d, want 1", got)
	}
	for _, fast := range []bool{true, false} {
		rec := source(strings.Replace(doc, "v1", "v2", 1)).with(func(r *compileRequest) { r.job.Fast = fast }).send(t, handler)
		pdfOf(t, handler, rec)
		if timing := responseTiming(t, rec); timing.PreambleStatus != "failed" {
			t.Fatalf("fast=%v: preambleStatus = %q, want failed", fast, timing.PreambleStatus)
		}
	}
	if got := countLines(t, counterFile); got != 1 {
		t.Fatalf("iniTeX runs = %d after retries, want 1", got)
	}
}

func TestRejectedFormatIsNotFetchedAgain(t *testing.T) {
	handler, _, _ := testService(t, testOptions{slots: 1})
	installFakeFmtToolchain(t, filepath.Join(t.TempDir(), "ini-count"))
	store := testStorageOf(handler)

	doc := "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello\n\\end{document}\n"
	files := writeTempFiles(t, map[string]string{"main.tex": doc})
	info, ok := extractPreamble("pdflatex", "pdfTeX 3.141592653-2.6-1.40.28 (TeX Live 2025)", "main.tex", diskSources(t, files))
	if !ok {
		t.Fatal("extractPreamble failed")
	}
	corrupt, err := compressFmt([]byte("CORRUPT-FMT"))
	if err != nil {
		t.Fatal(err)
	}
	store.artifacts.mu.Lock()
	store.artifacts.objects[fmtCacheKey("pdflatex", info.hash)] = corrupt
	store.artifacts.mu.Unlock()

	if pdf := pdfOf(t, handler, source(doc).send(t, handler)); !strings.HasPrefix(pdf, "%PDF-1.5 latexmk-standard") {
		t.Fatalf("expected standard fallback, got %q", pdf)
	}
	store.artifacts.takeGets()
	rec := source(doc).send(t, handler)
	pdfOf(t, handler, rec)
	if gets := fmtGets(store.artifacts.takeGets()); len(gets) != 0 {
		t.Fatalf("rejected format fetched again: %v", gets)
	}
	if timing := responseTiming(t, rec); timing.PreambleStatus != "failed" {
		t.Fatalf("preambleStatus = %q, want failed", timing.PreambleStatus)
	}
}

func TestFastPassDumpsFormatAfterItsPDF(t *testing.T) {
	counterFile := filepath.Join(t.TempDir(), "ini-count")
	handler, _, _ := testService(t, testOptions{slots: 1})
	installFakeFmtToolchain(t, counterFile)
	store := testStorageOf(handler)

	docA := "\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n"
	pdfOf(t, handler, source(docA).send(t, handler))
	if got := countLines(t, counterFile); got != 1 {
		t.Fatalf("iniTeX runs = %d, want 1", got)
	}

	docB := "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello\n\\end{document}\n"
	fast := func(r *compileRequest) { r.job.Fast = true }
	rec := source(docB).with(fast).send(t, handler)
	if pdf := pdfOf(t, handler, rec); !strings.HasPrefix(pdf, "%PDF-1.5 standard") {
		t.Fatalf("expected a plain fast pass, got %q", pdf)
	}
	timing := responseTiming(t, rec)
	if timing.PassMode != "fast" || timing.PreambleStatus != "deferred" || timing.PreambleBuildMs != nil {
		t.Fatalf("expected a deferred dump outside result.json, got %+v", timing)
	}
	if got := countLines(t, counterFile); got != 2 {
		t.Fatalf("iniTeX runs = %d, want 2", got)
	}
	files := writeTempFiles(t, map[string]string{"main.tex": docB})
	info, ok := extractPreamble("pdflatex", "pdfTeX 3.141592653-2.6-1.40.28 (TeX Live 2025)", "main.tex", diskSources(t, files))
	if !ok {
		t.Fatal("extractPreamble failed")
	}
	if _, saved := store.artifacts.read(fmtCacheKey("pdflatex", info.hash)); !saved {
		t.Fatal("deferred format was not saved to R2")
	}

	rec = source(strings.Replace(docB, "Hello", "Hello again", 1)).with(fast).send(t, handler)
	if pdf := pdfOf(t, handler, rec); !strings.HasPrefix(pdf, "%PDF-1.5 fmt=") {
		t.Fatalf("expected the deferred format, got %q", pdf)
	}
	if got := countLines(t, counterFile); got != 2 {
		t.Fatalf("iniTeX runs = %d, want 2", got)
	}
}

func TestFormatsAreSharedAcrossSlotsAndProjects(t *testing.T) {
	counterFile := filepath.Join(t.TempDir(), "ini-count")
	handler, _, _ := testService(t, testOptions{slots: 2})
	installFakeFmtToolchain(t, counterFile)
	store := testStorageOf(handler)

	doc := "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello\n\\end{document}\n"
	pdfOf(t, handler, source(doc).send(t, handler))
	store.artifacts.takeGets()

	other := "% Another project\n\\documentclass{article}   \n\\usepackage{amsmath} % maths\n\\begin{document}\nOther\n\\end{document}\n"
	rec := source(other).with(func(r *compileRequest) { r.job.ProjectID = otherID }).send(t, handler)
	if pdf := pdfOf(t, handler, rec); !strings.HasPrefix(pdf, "%PDF-1.5 latexmk-fmt=") {
		t.Fatalf("expected the shared format, got %q", pdf)
	}
	if placement := responsePlacement(t, rec); placement.Outcome != outcomeSpare {
		t.Fatalf("expected the other slot, got %+v", placement)
	}
	if got := countLines(t, counterFile); got != 1 {
		t.Fatalf("iniTeX runs = %d, want 1", got)
	}
	if gets := fmtGets(store.artifacts.takeGets()); len(gets) != 0 {
		t.Fatalf("shared format fetched from R2: %v", gets)
	}
}

func TestPrewarmBringsTheFormatFromR2(t *testing.T) {
	counterFile := filepath.Join(t.TempDir(), "ini-count")
	handler, work, _ := testService(t, testOptions{slots: 1})
	installFakeFmtToolchain(t, counterFile)
	store := testStorageOf(handler)

	doc := "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello\n\\end{document}\n"
	pdfOf(t, handler, source(doc).send(t, handler))
	if err := handler.slots[0].wipe(); err != nil {
		t.Fatal(err)
	}
	formats, err := newFmtStore(filepath.Join(work, "fmt"), false)
	if err != nil {
		t.Fatal(err)
	}
	handler.fmt = formats
	handler.scheduler.mu.Lock()
	handler.slots[0].owner = ""
	handler.scheduler.mu.Unlock()
	store.artifacts.takeGets()

	body, _ := json.Marshal(prewarmJob{ProjectID: testProject, Engine: "pdflatex", MainFile: "main.tex"})
	req := httptest.NewRequest(http.MethodPost, "/prewarm", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+testToken)
	req.Header.Set("Content-Type", "application/json")
	prewarm := httptest.NewRecorder()
	handler.ServeHTTP(prewarm, req)
	if prewarm.Code != http.StatusNoContent {
		t.Fatalf("prewarm status = %d, body = %s", prewarm.Code, prewarm.Body)
	}
	if gets := fmtGets(store.artifacts.takeGets()); len(gets) != 1 {
		t.Fatalf("prewarm format reads = %v, want 1", gets)
	}

	rec := compileRequest{timeoutMs: 1000, job: job{ProjectID: testProject, Engine: "pdflatex", MainFile: "main.tex"}}.send(t, handler)
	if pdf := pdfOf(t, handler, rec); !strings.HasPrefix(pdf, "%PDF-1.5 latexmk-fmt=") {
		t.Fatalf("expected the prewarmed format, got %q", pdf)
	}
	if gets := fmtGets(store.artifacts.takeGets()); len(gets) != 0 {
		t.Fatalf("compile fetched the prewarmed format again: %v", gets)
	}
	if got := countLines(t, counterFile); got != 1 {
		t.Fatalf("iniTeX runs = %d, want 1", got)
	}
}

func TestPrewarmRejectsAnInvalidMainFile(t *testing.T) {
	for _, body := range []string{
		`{"projectId":"` + testProject + `","engine":"pdflatex","mainFile":"../main.tex"}`,
		`{"projectId":"` + testProject + `","engine":"pdflatex","mainFile":"main.bib"}`,
		`{"projectId":"` + testProject + `","mainFile":"main.tex"}`,
	} {
		if _, err := parsePrewarmJob(strings.NewReader(body)); err == nil {
			t.Fatalf("accepted %s", body)
		}
	}
}

func TestPreambleHashIgnoresWhatTeXNeverReads(t *testing.T) {
	hashOf := func(main string) string {
		t.Helper()
		info, ok := extractPreamble("pdflatex", "TeX Live 2025", "main.tex", diskSources(t, writeTempFiles(t, map[string]string{"main.tex": main + "\\begin{document}\nBody\n\\end{document}\n"})))
		if !ok {
			t.Fatalf("extractPreamble failed for %q", main)
		}
		return info.hash
	}
	base := hashOf("\\documentclass{article}\n\\newcommand{\\x}{a%\nb}\n")
	for _, same := range []string{
		"% A title comment\n\\documentclass{article}\n\\newcommand{\\x}{a%\nb}\n",
		"\\documentclass{article}   \n\\newcommand{\\x}{a% joined\nb}\n",
		"\\documentclass{article}\r\n    % indented comment\n\\newcommand{\\x}{a%\nb}\n",
	} {
		if hashOf(same) != base {
			t.Fatalf("%q changed the hash", same)
		}
	}
	for _, different := range []string{
		// Without the comment, the line ends in a space.
		"\\documentclass{article}\n\\newcommand{\\x}{a\nb}\n",
		"\\documentclass{article}\n\n\\newcommand{\\x}{a%\nb}\n",
		"\\documentclass{article}\n\\newcommand{\\x}{a %\nb}\n",
	} {
		if hashOf(different) == base {
			t.Fatalf("%q kept the hash", different)
		}
	}
	// A space before a comment makes the space a line end would.
	if hashOf("\\documentclass{article}\n\\newcommand{\\x}{a %\nb}\n") != hashOf("\\documentclass{article}\n\\newcommand{\\x}{a\nb}\n") {
		t.Fatal("a comment after a space changed the hash")
	}
	// A preamble that changes catcodes is hashed as written.
	catcode := "\\documentclass{article}\n\\catcode`\\%=12\n"
	if hashOf(catcode) == hashOf(catcode+"% now text\n") {
		t.Fatal("a catcode preamble ignored a % line")
	}
}

func TestPreambleDepsUseKnownHashes(t *testing.T) {
	files := writeTempFiles(t, map[string]string{
		"main.tex":      "\\documentclass{article}\n\\usepackage{mymacros}\n\\begin{document}\nBody\n\\end{document}\n",
		"mymacros.sty":  "\\ProvidesPackage{mymacros}\n\\input{defs}\n",
		"defs.tex":      "\\newcommand{\\foo}{v1}\n",
		"unused.sty":    "\\ProvidesPackage{unused}\n",
		"style.bbx":     "\\ProvidesFile{style.bbx}\n",
		"chapter.tex":   "Chapter\n",
		"figure.pdf":    "%PDF",
		"refs/refs.bib": "@article{a}",
	})
	src := diskSources(t, files)
	reads := map[string]int{}
	read := src.read
	src.read = func(rel string) ([]byte, error) {
		reads[rel]++
		return read(rel)
	}
	formats, err := newFmtStore(filepath.Join(t.TempDir(), "fmt"), false)
	if err != nil {
		t.Fatal(err)
	}
	src.store = formats
	first, ok := extractPreamble("pdflatex", "TeX Live 2025", "main.tex", src)
	if !ok {
		t.Fatal("extractPreamble failed")
	}
	for _, unread := range []string{"chapter.tex", "figure.pdf", "refs/refs.bib"} {
		if reads[unread] != 0 {
			t.Fatalf("read %s, which no preamble loads", unread)
		}
	}
	clear(reads)
	second, _ := extractPreamble("pdflatex", "TeX Live 2025", "main.tex", src)
	if second.hash != first.hash {
		t.Fatal("the hash changed between identical extractions")
	}
	if len(reads) != 1 || reads["main.tex"] != 1 {
		t.Fatalf("second extraction read %v, want only main.tex", reads)
	}
	for path, content := range map[string]string{
		"defs.tex":   "\\newcommand{\\foo}{v2}\n",
		"unused.sty": "\\ProvidesPackage{unused}[v2]\n",
		"style.bbx":  "\\ProvidesFile{style.bbx}[v2]\n",
	} {
		changed := diskSources(t, files)
		changed.hashes[path] = hashSource(content)
		if err := os.WriteFile(files[path], []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
		info, _ := extractPreamble("pdflatex", "TeX Live 2025", "main.tex", changed)
		if info.hash == first.hash {
			t.Fatalf("editing %s kept the hash", path)
		}
	}
}

func TestFmtStoreEvictsLeastRecentlyUsed(t *testing.T) {
	formats, err := newFmtStore(filepath.Join(t.TempDir(), "fmt"), false)
	if err != nil {
		t.Fatal(err)
	}
	formats.max = 10
	paths := map[string]string{}
	for _, key := range []string{"a", "b"} {
		if paths[key], err = formats.put(key, []byte("1234")); err != nil {
			t.Fatal(err)
		}
	}
	linked := filepath.Join(t.TempDir(), "a.fmt")
	if err := os.Link(paths["a"], linked); err != nil {
		t.Fatal(err)
	}
	formats.lookup("a")
	if _, err := formats.put("c", []byte("1234")); err != nil {
		t.Fatal(err)
	}
	if _, ok := formats.lookup("b"); ok {
		t.Fatal("b survived eviction")
	}
	if _, ok := formats.lookup("a"); !ok {
		t.Fatal("recently used a was evicted")
	}
	if _, err := formats.put("d", []byte("1234567890")); err != nil {
		t.Fatal(err)
	}
	if _, ok := formats.lookup("a"); ok {
		t.Fatal("a survived eviction")
	}
	if data, err := os.ReadFile(linked); err != nil || string(data) != "1234" {
		t.Fatalf("linked format = %q, %v", data, err)
	}
	if _, err := formats.put("huge", make([]byte, 11)); err == nil {
		t.Fatal("stored a format larger than the store")
	}
}
