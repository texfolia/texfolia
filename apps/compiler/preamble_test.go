package main

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// diskSources reads files written by writeTempFiles, hashing each as the app
// names a saved source.
func diskSources(t *testing.T, files map[string]string) preambleSources {
	t.Helper()
	hashes := make(map[string]string, len(files))
	for rel, full := range files {
		data, err := os.ReadFile(full)
		if err != nil {
			t.Fatal(err)
		}
		hashes[rel] = hashSource(string(data))
	}
	return preambleSources{hashes: hashes, read: func(rel string) ([]byte, error) { return os.ReadFile(files[rel]) }}
}

func writeTempFiles(t *testing.T, files map[string]string) map[string]string {
	t.Helper()
	dir := t.TempDir()
	out := make(map[string]string, len(files))
	for rel, content := range files {
		full := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
		out[rel] = full
	}
	return out
}

func TestExtractPreambleAndLineNumberPreservation(t *testing.T) {
	mainSrc := strings.Join([]string{
		"% Header comment with % and \\begin{document} inside comment",
		"\\documentclass[11pt]{article}",
		"\\usepackage{amsmath}",
		"\\usepackage[backend=biber]{biblatex}",
		"% another comment",
		"\\begin{document}",
		"\\section{Intro}",
		"Hello world!",
		"\\end{document}",
	}, "\n") + "\n"

	files := writeTempFiles(t, map[string]string{"main.tex": mainSrc})
	info, ok := extractPreamble("pdflatex", "TeX Live 2025", "main.tex", diskSources(t, files))
	if !ok {
		t.Fatal("expected standard preamble to be detected")
	}
	if info.preambleLines != 5 {
		t.Fatalf("preambleLines = %d, want 5", info.preambleLines)
	}
	if len(info.hash) != 64 {
		t.Fatalf("expected 64-char sha256 hex, got %q", info.hash)
	}

	stripped := string(buildStrippedMain(info.main, info))
	origLines := strings.Split(mainSrc, "\n")
	strippedLines := strings.Split(stripped, "\n")
	if len(strippedLines) != len(origLines) {
		t.Fatalf("line count changed: got %d, want %d", len(strippedLines), len(origLines))
	}
	for i := 0; i < info.preambleLines; i++ {
		if strippedLines[i] != "%" {
			t.Fatalf("preamble line %d = %q, want \"%%\"", i+1, strippedLines[i])
		}
	}
	for i := info.preambleLines; i < len(origLines); i++ {
		if strippedLines[i] != origLines[i] {
			t.Fatalf("body line %d = %q, want %q", i+1, strippedLines[i], origLines[i])
		}
	}
}

func TestExtractPreambleHashInvalidation(t *testing.T) {
	baseFiles := map[string]string{
		"main.tex":           "\\documentclass{article}\n\\usepackage{mymacros}\n\\input{preamble_defs}\n\\begin{document}\n\\input{chapters/intro}\nBody v1\n\\end{document}\n",
		"mymacros.sty":       "\\ProvidesPackage{mymacros}\n\\newcommand{\\foo}{v1}\n",
		"preamble_defs.tex":  "\\input{nested_defs}\n",
		"nested_defs.tex":    "\\newcommand{\\bar}{v1}\n",
		"chapters/intro.tex": "Chapter 1 v1\n",
	}
	hashOf := func(overrides map[string]string, release, mainFile string) string {
		merged := make(map[string]string, len(baseFiles))
		for k, v := range baseFiles {
			merged[k] = v
		}
		for k, v := range overrides {
			merged[k] = v
		}
		info, ok := extractPreamble("pdflatex", release, mainFile, diskSources(t, writeTempFiles(t, merged)))
		if !ok {
			t.Fatalf("extractPreamble failed for %v", overrides)
		}
		return info.hash
	}

	base := hashOf(nil, "TeX Live 2025", "main.tex")

	// Body edit in main.tex must NOT invalidate preambleHash.
	bodyEdit := hashOf(map[string]string{
		"main.tex": strings.Replace(baseFiles["main.tex"], "Body v1", "Body v2 with more text", 1),
	}, "TeX Live 2025", "main.tex")
	if bodyEdit != base {
		t.Fatal("body edit unexpectedly changed preambleHash")
	}

	// Body-only chapter edit must NOT invalidate preambleHash.
	chapterEdit := hashOf(map[string]string{
		"chapters/intro.tex": "Chapter 1 v2",
	}, "TeX Live 2025", "main.tex")
	if chapterEdit != base {
		t.Fatal("post-preamble chapter edit unexpectedly changed preambleHash")
	}

	// Preamble edit MUST invalidate preambleHash.
	preambleEdit := hashOf(map[string]string{
		"main.tex": strings.Replace(baseFiles["main.tex"], "\\usepackage{mymacros}", "\\usepackage{mymacros}\n\\usepackage{amsmath}", 1),
	}, "TeX Live 2025", "main.tex")
	if preambleEdit == base {
		t.Fatal("preamble edit did not invalidate preambleHash")
	}

	// Local .sty edit MUST invalidate preambleHash.
	styEdit := hashOf(map[string]string{
		"mymacros.sty": "\\ProvidesPackage{mymacros}\n\\newcommand{\\foo}{v2}\n",
	}, "TeX Live 2025", "main.tex")
	if styEdit == base {
		t.Fatal("local .sty edit did not invalidate preambleHash")
	}

	// Transitively \input'd preamble .tex edit MUST invalidate preambleHash.
	nestedEdit := hashOf(map[string]string{
		"nested_defs.tex": "\\newcommand{\\bar}{v2}\n",
	}, "TeX Live 2025", "main.tex")
	if nestedEdit == base {
		t.Fatal("transitive preamble .tex edit did not invalidate preambleHash")
	}

	// Different TeX Live release MUST invalidate preambleHash.
	releaseChange := hashOf(nil, "TeX Live 2026", "main.tex")
	if releaseChange == base {
		t.Fatal("TeX Live release change did not invalidate preambleHash")
	}
}

func TestExtractPreambleRejectsIncompatibleConstructs(t *testing.T) {
	cases := []struct {
		name   string
		engine string
		src    string
	}{
		{"xelatex unsupported", "xelatex", "\\documentclass{article}\n\\begin{document}\nhi\n\\end{document}\n"},
		{"lualatex unsupported", "lualatex", "\\documentclass{article}\n\\begin{document}\nhi\n\\end{document}\n"},
		{"no documentclass", "pdflatex", "\\begin{document}\nhi\n\\end{document}\n"},
		{"no begin document", "pdflatex", "\\documentclass{article}\nhello\n"},
		{"midline begin document", "pdflatex", "\\documentclass{article}\\begin{document}\nhi\n\\end{document}\n"},
		{"endofdump conflict", "pdflatex", "\\documentclass{article}\n\\csname endofdump\\endcsname\n\\begin{document}\nhi\n\\end{document}\n"},
		{"explicit dump", "pdflatex", "\\documentclass{article}\n\\dump\n\\begin{document}\nhi\n\\end{document}\n"},
		{"filecontents", "pdflatex", "\\documentclass{article}\n\\begin{filecontents*}{a.bib}\n@article{a}\n\\end{filecontents*}\n\\begin{document}\nhi\n\\end{document}\n"},
		{"subfiles class", "pdflatex", "\\documentclass[main.tex]{subfiles}\n\\begin{document}\nhi\n\\end{document}\n"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			files := writeTempFiles(t, map[string]string{"main.tex": tc.src})
			if _, ok := extractPreamble(tc.engine, "TeX Live 2025", "main.tex", diskSources(t, files)); ok {
				t.Fatalf("expected %s to be rejected", tc.name)
			}
		})
	}
}

// fakeFmtToolchain installs fake pdflatex and latexmk binaries that support
// -ini format dumping, -fmt=<hash> compilation via TEXFORMATS, and error triggers.
func installFakeFmtToolchain(t *testing.T, counterFile string) {
	t.Helper()
	bin := t.TempDir()

	pdflatexScript := `#!/bin/sh
set -eu
if [ "${1:-}" = "--version" ]; then
	echo "pdfTeX 3.141592653-2.6-1.40.28 (TeX Live 2025)"
	exit 0
fi
if [ "${1:-}" = "-ini" ]; then
	echo "ini" >> "` + counterFile + `"
	out=""
	job=""
	preamble=""
	for arg in "$@"; do
		case "$arg" in
			-output-directory=*) out="${arg#-output-directory=}" ;;
			-jobname=*) job="${arg#-jobname=}" ;;
			*.tex) preamble="$arg" ;;
		esac
	done
	if grep -q "FAIL_INI" "$preamble"; then
		echo "! Undefined control sequence." >&2
		exit 1
	fi
	printf 'FAKE-FMT-DATA\n' > "$out/$job.fmt"
	exit 0
fi
fmt=""
out=""
src=""
for arg in "$@"; do
	case "$arg" in
		-fmt=*) fmt="${arg#-fmt=}" ;;
		-output-directory=*) out="${arg#-output-directory=}" ;;
		./*) src="$arg" ;;
	esac
done
name="${src##*/}"
name="${name%.tex}"
if [ -n "$fmt" ]; then
	fmtDir="${TEXFORMATS%%:*}"
	if [ ! -f "$fmtDir/$fmt.fmt" ]; then
		echo "I can't find the format file '$fmt.fmt'!"
		exit 1
	fi
	if grep -q "CORRUPT-FMT" "$fmtDir/$fmt.fmt"; then
		echo "Fatal format file error; I'm stymied"
		exit 1
	fi
	printf '%%PDF-1.5 fmt=%s\n' "$fmt" > "$out/$name.pdf"
else
	printf '%%PDF-1.5 standard\n' > "$out/$name.pdf"
fi
cat "$src" >> "$out/$name.pdf"
echo "aux" > "$out/$name.aux"
if grep -n "TRIGGER_BODY_ERROR" "$src" >/tmp/errline.$$ 2>/dev/null; then
	line=$(cut -d: -f1 /tmp/errline.$$ | head -n1)
	rm -f /tmp/errline.$$
	printf './%s.tex:%s: Undefined control sequence.\n' "$name" "$line" > "$out/$name.log"
	exit 1
fi
rm -f /tmp/errline.$$
echo "ok" > "$out/$name.log"
`

	latexmkScript := `#!/bin/sh
set -eu
fmt=""
out=""
src=""
for arg in "$@"; do
	case "$arg" in
		-latexoption=-fmt=*) fmt="${arg#-latexoption=-fmt=}" ;;
		-outdir=*) out="${arg#-outdir=}" ;;
		./*) src="$arg" ;;
	esac
done
name="${src##*/}"
name="${name%.tex}"
if [ -n "$fmt" ]; then
	fmtDir="${TEXFORMATS%%:*}"
	if [ ! -f "$fmtDir/$fmt.fmt" ]; then
		echo "I can't find the format file '$fmt.fmt'!"
		exit 1
	fi
	if grep -q "CORRUPT-FMT" "$fmtDir/$fmt.fmt"; then
		echo "Fatal format file error; I'm stymied"
		exit 1
	fi
	printf '%%PDF-1.5 latexmk-fmt=%s\n' "$fmt" > "$out/$name.pdf"
else
	printf '%%PDF-1.5 latexmk-standard\n' > "$out/$name.pdf"
fi
cat "$src" >> "$out/$name.pdf"
echo "aux" > "$out/$name.aux"
if grep -n "TRIGGER_BODY_ERROR" "$src" >/tmp/errline.$$ 2>/dev/null; then
	line=$(cut -d: -f1 /tmp/errline.$$ | head -n1)
	rm -f /tmp/errline.$$
	printf './%s.tex:%s: Undefined control sequence.\n' "$name" "$line" > "$out/$name.log"
	exit 1
fi
rm -f /tmp/errline.$$
echo "ok" > "$out/$name.log"
`

	if err := os.WriteFile(filepath.Join(bin, "pdflatex"), []byte(pdflatexScript), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bin, "latexmk"), []byte(latexmkScript), 0755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func countLines(t *testing.T, filePath string) int {
	t.Helper()
	data, err := os.ReadFile(filePath)
	if err != nil {
		return 0
	}
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" {
		return 0
	}
	return len(strings.Split(trimmed, "\n"))
}

func TestPreambleFmtCacheMissWarmHitAndR2Restore(t *testing.T) {
	counterFile := filepath.Join(t.TempDir(), "ini-count")
	handler, _, _ := testService(t, testOptions{slots: 1})
	installFakeFmtToolchain(t, counterFile)
	store := testStorageOf(handler)

	docV1 := "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello v1\n\\end{document}\n"
	docV2 := "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello v2\n\\end{document}\n"

	// 1. Cold compile: misses RAM + R2, builds .fmt, uploads compressed .fmt to R2.
	rec1 := source(docV1).send(t, handler)
	if rec1.Code != http.StatusOK {
		t.Fatalf("first compile failed: %d %s", rec1.Code, rec1.Body)
	}
	timing1 := responseTiming(t, rec1)
	if timing1.PreambleCacheHit == nil || *timing1.PreambleCacheHit {
		t.Fatalf("expected preambleCacheHit=false on cold miss, got %v", timing1.PreambleCacheHit)
	}
	if timing1.PreambleBuildMs == nil {
		t.Fatal("expected preambleBuildMs to be recorded on cache miss")
	}
	if countLines(t, counterFile) != 1 {
		t.Fatalf("expected 1 iniTeX build, got %d", countLines(t, counterFile))
	}
	resp1 := readResponse(t, handler, bytes.NewReader(rec1.Body.Bytes()))
	if !strings.HasPrefix(string(resp1.entries["output.pdf"]), "%PDF-1.5 latexmk-fmt=") {
		t.Fatalf("expected fmt-backed latexmk PDF, got %q", resp1.entries["output.pdf"])
	}

	// Verify compressed .fmt was stored in R2.
	var r2FmtKey string
	store.artifacts.mu.Lock()
	for k := range store.artifacts.objects {
		if strings.HasPrefix(k, "fmt/pdflatex/") && strings.HasSuffix(k, ".fmt.zst") {
			r2FmtKey = k
		}
	}
	store.artifacts.mu.Unlock()
	if r2FmtKey == "" {
		t.Fatal("expected compressed .fmt object to be uploaded to R2")
	}

	// 2. Warm body edit: hits slot RAM cache without running iniTeX or reading R2.
	store.artifacts.takeGets()
	rec2 := source(docV2).with(func(r *compileRequest) { r.job.Fast = true }).send(t, handler)
	if rec2.Code != http.StatusOK {
		t.Fatalf("warm edit failed: %d %s", rec2.Code, rec2.Body)
	}
	timing2 := responseTiming(t, rec2)
	if timing2.PreambleCacheHit == nil || !*timing2.PreambleCacheHit {
		t.Fatalf("expected preambleCacheHit=true on warm body edit, got %v", timing2.PreambleCacheHit)
	}
	if timing2.PreambleBuildMs != nil {
		t.Fatalf("expected no preambleBuildMs on warm hit, got %v", *timing2.PreambleBuildMs)
	}
	if countLines(t, counterFile) != 1 {
		t.Fatalf("expected no additional iniTeX build on warm hit, got %d", countLines(t, counterFile))
	}
	resp2 := readResponse(t, handler, bytes.NewReader(rec2.Body.Bytes()))
	if !strings.HasPrefix(string(resp2.entries["output.pdf"]), "%PDF-1.5 fmt=") {
		t.Fatalf("expected fmt-backed fast direct PDF, got %q", resp2.entries["output.pdf"])
	}

	// 3. Cold slot (after wiping slot RAM/disk) restores .fmt from R2 with zero iniTeX runs.
	if err := handler.slots[0].wipe(); err != nil {
		t.Fatal(err)
	}
	rec3 := source(docV2).send(t, handler)
	if rec3.Code != http.StatusOK {
		t.Fatalf("R2 restore compile failed: %d %s", rec3.Code, rec3.Body)
	}
	timing3 := responseTiming(t, rec3)
	if timing3.PreambleCacheHit == nil || !*timing3.PreambleCacheHit {
		t.Fatalf("expected preambleCacheHit=true on R2 restore, got %v", timing3.PreambleCacheHit)
	}
	if countLines(t, counterFile) != 1 {
		t.Fatalf("expected R2 restore to skip iniTeX, got %d builds", countLines(t, counterFile))
	}
}

func TestPreambleFmtFallbackAndExactErrorLines(t *testing.T) {
	counterFile := filepath.Join(t.TempDir(), "ini-count")
	handler, _, _ := testService(t, testOptions{slots: 1})
	installFakeFmtToolchain(t, counterFile)
	store := testStorageOf(handler)

	// 1. iniTeX failure falls back seamlessly to standard latexmk.
	failIniDoc := "\\documentclass{article}\n% FAIL_INI\n\\begin{document}\nHello\n\\end{document}\n"
	rec := source(failIniDoc).send(t, handler)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected transparent fallback on iniTeX failure, got %d %s", rec.Code, rec.Body)
	}
	resp := readResponse(t, handler, bytes.NewReader(rec.Body.Bytes()))
	if !strings.HasPrefix(string(resp.entries["output.pdf"]), "%PDF-1.5 latexmk-standard") {
		t.Fatalf("expected standard latexmk PDF on iniTeX fallback, got %q", resp.entries["output.pdf"])
	}

	// 2. Clean build bypasses .fmt cache completely.
	normalDoc := "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello\n\\end{document}\n"
	recClean := source(normalDoc).with(func(r *compileRequest) { r.job.Clean = true }).send(t, handler)
	if recClean.Code != http.StatusOK {
		t.Fatalf("clean build failed: %d %s", recClean.Code, recClean.Body)
	}
	timingClean := responseTiming(t, recClean)
	if timingClean.PreambleCacheHit != nil {
		t.Fatalf("expected clean build to skip preamble cache, got preambleCacheHit=%v", *timingClean.PreambleCacheHit)
	}

	// 3. Corrupt R2 .fmt triggers format-error detection, eviction, and transparent standard fallback.
	files := writeTempFiles(t, map[string]string{"main.tex": normalDoc})
	info, ok := extractPreamble("pdflatex", "pdfTeX 3.141592653-2.6-1.40.28 (TeX Live 2025)", "main.tex", diskSources(t, files))
	if !ok {
		t.Fatal("extractPreamble failed")
	}
	corruptZst, err := compressFmt([]byte("CORRUPT-FMT"))
	if err != nil {
		t.Fatal(err)
	}
	store.artifacts.mu.Lock()
	store.artifacts.objects[fmtCacheKey("pdflatex", info.hash)] = corruptZst
	store.artifacts.mu.Unlock()
	recCorrupt := source(normalDoc).send(t, handler)
	if recCorrupt.Code != http.StatusOK {
		t.Fatalf("expected transparent fallback on corrupt .fmt, got %d %s", recCorrupt.Code, recCorrupt.Body)
	}
	respCorrupt := readResponse(t, handler, bytes.NewReader(recCorrupt.Body.Bytes()))
	if !strings.HasPrefix(string(respCorrupt.entries["output.pdf"]), "%PDF-1.5 latexmk-standard") {
		t.Fatalf("expected standard fallback PDF after corrupt .fmt, got %q", respCorrupt.entries["output.pdf"])
	}

	// 4. Body error with a valid cached .fmt preserves exact 1-based line numbers in diagnostics.
	store.artifacts.mu.Lock()
	delete(store.artifacts.objects, fmtCacheKey("pdflatex", info.hash))
	store.artifacts.mu.Unlock()
	if recOk := source(normalDoc).send(t, handler); recOk.Code != http.StatusOK {
		t.Fatalf("warmup build failed: %d", recOk.Code)
	}
	errDoc := strings.Join([]string{
		"\\documentclass{article}",
		"\\usepackage{amsmath}",
		"\\begin{document}",
		"Line 4 ok",
		"Line 5 ok",
		"Line 6 TRIGGER_BODY_ERROR",
		"\\end{document}",
	}, "\n") + "\n"
	recErr := source(errDoc).send(t, handler)
	if recErr.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on body error, got %d", recErr.Code)
	}
	respErr := readResponse(t, handler, bytes.NewReader(recErr.Body.Bytes()))
	if !strings.Contains(string(respErr.result.Diagnostics), `"line":6`) {
		t.Fatalf("expected diagnostic at exact line 6, got %s", respErr.result.Diagnostics)
	}
}

// TestRealTeXLivePreambleFmt runs against real pdflatex/latexmk when TeX Live
// is installed (e.g., inside the compiler Docker image).
func TestRealTeXLivePreambleFmt(t *testing.T) {
	if _, err := exec.LookPath("pdflatex"); err != nil {
		t.Skip("pdflatex not installed; run inside TeX Live image for real-engine verification")
	}
	if _, err := exec.LookPath("latexmk"); err != nil {
		t.Skip("latexmk not installed")
	}

	handler, _, _ := testService(t, testOptions{slots: 1, useRealTeX: true})

	bib := "@article{knuth1984,\n  author={Donald E. Knuth},\n  title={Literate Programming},\n  journal={The Computer Journal},\n  year={1984}\n}\n"
	styV1 := "\\ProvidesPackage{mymacros}\n\\newcommand{\\greeting}{GreetingOne}\n"
	styV2 := "\\ProvidesPackage{mymacros}\n\\newcommand{\\greeting}{GreetingTwo}\n"
	makeDoc := func(bodyLine string) string {
		return strings.Join([]string{
			"\\documentclass{article}",
			"\\usepackage{amsmath}",
			"\\usepackage{tikz}",
			"\\usetikzlibrary{arrows.meta,positioning,calc,shapes.geometric}",
			"\\usepackage[backend=biber]{biblatex}",
			"\\addbibresource{refs.bib}",
			"\\usepackage{hyperref}",
			"\\usepackage{mymacros}",
			"",
			"\\begin{document}",
			"\\section{Introduction}",
			bodyLine,
			"\\begin{tikzpicture}\\draw (0,0) circle (1cm);\\end{tikzpicture}",
			"\\printbibliography",
			"\\end{document}",
		}, "\n") + "\n"
	}

	// 1. Cold compile builds .fmt and converges bibliography.
	rec1 := sources(map[string]string{
		"main.tex":     makeDoc("\\greeting\\ \\cite{knuth1984} $E=mc^2$ v1."),
		"mymacros.sty": styV1,
		"refs.bib":     bib,
	}).with(func(r *compileRequest) { r.timeoutMs = 30000 }).send(t, handler)
	if rec1.Code != http.StatusOK {
		t.Fatalf("cold compile failed: %d %s", rec1.Code, rec1.Body)
	}
	t1 := responseTiming(t, rec1)
	if t1.PreambleCacheHit == nil || *t1.PreambleCacheHit {
		t.Fatalf("expected cold preamble miss, got %v", t1.PreambleCacheHit)
	}
	if t1.PreambleBuildMs == nil || *t1.PreambleBuildMs <= 0 {
		t.Fatalf("expected positive preambleBuildMs, got %v", t1.PreambleBuildMs)
	}

	// 2. Warm fast edit hits .fmt cache and preserves SyncTeX line numbers.
	rec2 := sources(map[string]string{
		"main.tex":     makeDoc("\\greeting\\ \\cite{knuth1984} $E=mc^2$ v2."),
		"mymacros.sty": styV1,
		"refs.bib":     bib,
	}).with(func(r *compileRequest) {
		r.timeoutMs = 30000
		r.job.Fast = true
	}).send(t, handler)
	if rec2.Code != http.StatusOK {
		t.Fatalf("warm edit failed: %d %s", rec2.Code, rec2.Body)
	}
	t2 := responseTiming(t, rec2)
	if t2.PreambleCacheHit == nil || !*t2.PreambleCacheHit {
		t.Fatalf("expected warm preamble hit, got %v", t2.PreambleCacheHit)
	}
	t.Logf("Real TeX Live warm fast compile with .fmt: compileMs=%.1fms (preambleBuildMs=%.1fms on miss)", *t2.CompileMs, *t1.PreambleBuildMs)

	// Verify SyncTeX references main.tex and exact line 11 (\section{Introduction}) / line 12 (bodyLine).
	store := testStorageOf(handler)
	resp2 := readResponse(t, handler, bytes.NewReader(rec2.Body.Bytes()))
	var synctexKey string
	for _, f := range resp2.result.Files {
		if f.Path == "main.synctex.gz" {
			synctexKey = f.Key
		}
	}
	if synctexKey == "" {
		t.Fatal("expected main.synctex.gz artifact")
	}
	gzBytes, ok := store.artifacts.read(synctexKey)
	if !ok {
		t.Fatal("main.synctex.gz missing from artifacts")
	}
	gz, err := gzip.NewReader(bytes.NewReader(gzBytes))
	if err != nil {
		t.Fatal(err)
	}
	synctexRaw, err := io.ReadAll(gz)
	_ = gz.Close()
	if err != nil {
		t.Fatal(err)
	}
	synctex := string(synctexRaw)
	if !strings.Contains(synctex, "Input:1:") || !strings.Contains(synctex, "main.tex") {
		t.Fatalf("SyncTeX missing Input:1 for main.tex:\n%s", synctex[:min(len(synctex), 400)])
	}
	if !strings.Contains(synctex, "1,11:") && !strings.Contains(synctex, "1,12:") {
		t.Fatalf("SyncTeX missing exact body line numbers 11/12:\n%s", synctex[:min(len(synctex), 800)])
	}

	// 3. Body syntax error on line 12 reports exact line 12 in diagnostics.
	recErr := sources(map[string]string{
		"main.tex":     makeDoc("\\undefinedcommandhere"),
		"mymacros.sty": styV1,
		"refs.bib":     bib,
	}).with(func(r *compileRequest) {
		r.timeoutMs = 30000
		r.job.Fast = true
	}).send(t, handler)
	if recErr.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on body error, got %d", recErr.Code)
	}
	respErr := readResponse(t, handler, bytes.NewReader(recErr.Body.Bytes()))
	if !strings.Contains(string(respErr.result.Diagnostics), `"line":12`) {
		t.Fatalf("expected diagnostic at exact line 12, got %s", respErr.result.Diagnostics)
	}

	// 4. Editing local .sty invalidates .fmt hash and rebuilds cleanly.
	recSty := sources(map[string]string{
		"main.tex":     makeDoc("\\greeting\\ \\cite{knuth1984} $E=mc^2$ v3."),
		"mymacros.sty": styV2,
		"refs.bib":     bib,
	}).with(func(r *compileRequest) { r.timeoutMs = 30000 }).send(t, handler)
	if recSty.Code != http.StatusOK {
		t.Fatalf("post-sty edit failed: %d %s", recSty.Code, recSty.Body)
	}
	tSty := responseTiming(t, recSty)
	if tSty.PreambleCacheHit == nil || *tSty.PreambleCacheHit {
		t.Fatalf("expected .sty edit to miss preamble cache and rebuild, got %v", tSty.PreambleCacheHit)
	}
}
