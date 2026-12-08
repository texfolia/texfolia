package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// fakeDirectEngine stands in for pdflatex/xelatex/lualatex invoked directly in
// fast single-pass mode. It asserts the single-pass flags and environment, and
// writes a PDF prefixed with "%PDF-1.5 fast" so tests can verify latexmk was
// bypassed.
const fakeDirectEngine = `#!/bin/sh
set -eu
[ "$1 $2 $3 $4" = "-interaction=nonstopmode -file-line-error -synctex=1 -no-shell-escape" ]
[ "$shell_escape" = f ] && [ "$openout_any" = p ] && [ "$openin_any" = a ] && [ "$max_print_line" = 10000 ]
out="${5#-output-directory=}"
case "$6" in ./*) ;; *) exit 99 ;; esac
name="${6##*/}"
name="${name%.tex}"
# Ensure internal cache metadata files were never leaked into out/.
[ ! -e "$out/.texfolia-bib-digest" ] && [ ! -e "$out/.texfolia-unconverged" ]
text=$(cat "$6")
case "$text" in
env)
	printf '%%PDF-1.5 fast %s %s\n' "${SOURCE_DATE_EPOCH:-unset}" "$out" > "$out/$name.pdf"
	echo transcript > "$out/$name.log"
	;;
aux-changed)
	printf '%%PDF-1.5 fast\n' > "$out/$name.pdf"
	echo transcript > "$out/$name.log"
	echo 'new-aux-content' > "$out/$name.aux"
	;;
rerun-log)
	printf '%%PDF-1.5 fast\n' > "$out/$name.pdf"
	printf 'LaTeX Warning: Label(s) may have changed. Rerun to get cross-references right.\n' > "$out/$name.log"
	# Leave aux identical to cache so only the log triggers convergence.
	;;
*)
	printf '%%PDF-1.5 fast\n' > "$out/$name.pdf"
	cat "$6" >> "$out/$name.pdf"
	echo transcript > "$out/$name.log"
	# Keep existing aux untouched (identical to cache) to simulate prose-only edit.
	;;
esac
`

func installFakeDirectEngines(t *testing.T, handler *service) {
	t.Helper()
	bin := t.TempDir()
	for engine := range engines {
		if err := os.WriteFile(filepath.Join(bin, engine), []byte(fakeDirectEngine), 0755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	_ = handler
}

func TestFastPreviewFallsBackToFullWithoutCache(t *testing.T) {
	handler, _, _ := testService(t, testOptions{})
	installFakeDirectEngines(t, handler)

	req := source("hello").with(func(r *compileRequest) { r.job.Fast = true })
	rec := req.send(t, handler)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body)
	}
	resp := readResponse(t, handler, bytes.NewReader(rec.Body.Bytes()))
	timing := responseTiming(t, rec)

	if timing.PassMode != "full" || resp.result.PassMode != "full" {
		t.Fatalf("expected full pass on cold cache, got timing=%q result=%q", timing.PassMode, resp.result.PassMode)
	}
	if timing.NeedsConvergence || resp.result.NeedsConvergence {
		t.Fatal("full pass should not need convergence")
	}
	if strings.Contains(string(resp.entries["output.pdf"]), "fast") {
		t.Fatal("cold cache should have invoked latexmk, not direct engine")
	}
}

func TestFastPreviewProseEditSkipsLatexmkAndConvergence(t *testing.T) {
	handler, _, _ := testService(t, testOptions{})
	installFakeDirectEngines(t, handler)

	// Warm the cache with an initial full build.
	warm := sources(map[string]string{
		"main.tex": "initial",
		"refs.bib": "@article{a, title={A}}",
	}).send(t, handler)
	if warm.Code != http.StatusOK {
		t.Fatalf("warm build failed: %d", warm.Code)
	}

	// Prose-only edit with fast: true should run direct engine once and report no convergence needed.
	fast := sources(map[string]string{
		"main.tex": "edited prose",
		"refs.bib": "@article{a, title={A}}",
	}).with(func(r *compileRequest) { r.job.Fast = true }).send(t, handler)
	if fast.Code != http.StatusOK {
		t.Fatalf("fast build failed: %d %s", fast.Code, fast.Body)
	}
	resp := readResponse(t, handler, bytes.NewReader(fast.Body.Bytes()))
	timing := responseTiming(t, fast)

	if timing.PassMode != "fast" || resp.result.PassMode != "fast" {
		t.Fatalf("expected fast pass, got timing=%q result=%q", timing.PassMode, resp.result.PassMode)
	}
	if timing.NeedsConvergence || resp.result.NeedsConvergence {
		t.Fatal("prose-only edit with unchanged aux/bib should not need convergence")
	}
	if !strings.HasPrefix(string(resp.entries["output.pdf"]), "%PDF-1.5 fast\n") {
		t.Fatalf("expected direct engine PDF, got %q", resp.entries["output.pdf"])
	}
}

func TestFastPreviewDetectsAuxBibAndLogConvergenceTriggers(t *testing.T) {
	handler, _, _ := testService(t, testOptions{})
	installFakeDirectEngines(t, handler)

	// Initial full build populates cache + bib digest.
	if rec := sources(map[string]string{
		"main.tex": "initial",
		"refs.bib": "@article{a, title={A}}",
	}).send(t, handler); rec.Code != http.StatusOK {
		t.Fatalf("warm build failed: %d", rec.Code)
	}

	// 1. Editing .aux triggers needsConvergence=true.
	rec := sources(map[string]string{
		"main.tex": "aux-changed",
		"refs.bib": "@article{a, title={A}}",
	}).with(func(r *compileRequest) { r.job.Fast = true }).send(t, handler)
	if rec.Code != http.StatusOK {
		t.Fatalf("aux-changed build failed: %d", rec.Code)
	}
	if !responseTiming(t, rec).NeedsConvergence {
		t.Fatal("expected needsConvergence when .aux changed")
	}

	// A follow-up prose-only fast pass before full convergence STILL reports needsConvergence=true.
	rec = sources(map[string]string{
		"main.tex": "prose before convergence",
		"refs.bib": "@article{a, title={A}}",
	}).with(func(r *compileRequest) { r.job.Fast = true }).send(t, handler)
	if rec.Code != http.StatusOK || !responseTiming(t, rec).NeedsConvergence {
		t.Fatalf("expected unconverged marker to persist across fast passes")
	}

	// Full convergence clears the unconverged marker.
	rec = sources(map[string]string{
		"main.tex": "prose before convergence",
		"refs.bib": "@article{a, title={A}}",
	}).send(t, handler)
	if rec.Code != http.StatusOK || responseTiming(t, rec).PassMode != "full" || responseTiming(t, rec).NeedsConvergence {
		t.Fatalf("full build should clear convergence requirement")
	}

	// 2. Editing refs.bib triggers needsConvergence=true even when main.aux is untouched.
	rec = sources(map[string]string{
		"main.tex": "prose before convergence",
		"refs.bib": "@article{a, title={Updated Title}}",
	}).with(func(r *compileRequest) { r.job.Fast = true }).send(t, handler)
	if rec.Code != http.StatusOK || !responseTiming(t, rec).NeedsConvergence {
		t.Fatalf("expected needsConvergence when refs.bib changed")
	}

	// Full convergence updates the cached bib digest.
	rec = sources(map[string]string{
		"main.tex": "prose before convergence",
		"refs.bib": "@article{a, title={Updated Title}}",
	}).send(t, handler)
	if rec.Code != http.StatusOK {
		t.Fatalf("full convergence failed: %d", rec.Code)
	}

	// Subsequent prose edit now needs no convergence.
	rec = sources(map[string]string{
		"main.tex": "more prose",
		"refs.bib": "@article{a, title={Updated Title}}",
	}).with(func(r *compileRequest) { r.job.Fast = true }).send(t, handler)
	if rec.Code != http.StatusOK || responseTiming(t, rec).NeedsConvergence {
		t.Fatalf("expected no convergence after bib converged")
	}

	// 3. TeX log rerun warning triggers needsConvergence=true.
	rec = sources(map[string]string{
		"main.tex": "rerun-log",
		"refs.bib": "@article{a, title={Updated Title}}",
	}).with(func(r *compileRequest) { r.job.Fast = true }).send(t, handler)
	if rec.Code != http.StatusOK || !responseTiming(t, rec).NeedsConvergence {
		t.Fatalf("expected needsConvergence when TeX log warns to rerun")
	}
}

func TestCleanBuildAlwaysRunsFullConvergence(t *testing.T) {
	handler, _, _ := testService(t, testOptions{})
	installFakeDirectEngines(t, handler)

	if rec := source("initial").send(t, handler); rec.Code != http.StatusOK {
		t.Fatalf("warm build failed: %d", rec.Code)
	}

	// Even if both Clean and Fast are true, Clean wins and runs full latexmk.
	rec := source("edited").with(func(r *compileRequest) {
		r.job.Clean = true
		r.job.Fast = true
	}).send(t, handler)
	if rec.Code != http.StatusOK {
		t.Fatalf("clean build failed: %d", rec.Code)
	}
	timing := responseTiming(t, rec)
	if timing.PassMode != "full" || timing.NeedsConvergence {
		t.Fatalf("clean build must run full pass, got mode=%q needsConvergence=%v", timing.PassMode, timing.NeedsConvergence)
	}
}

func TestFastPassDatesThePDFAndNamesItsHash(t *testing.T) {
	handler, _, _ := testService(t, testOptions{})
	installFakeDirectEngines(t, handler)
	project := map[string]string{"main.tex": "env"}
	if warm := sources(project).send(t, handler); warm.Code != http.StatusOK {
		t.Fatalf("warm build failed: %d", warm.Code)
	}
	fast := sources(project).with(func(r *compileRequest) {
		r.job.Fast = true
		r.job.SourceDateEpoch = 1765000000
	}).send(t, handler)
	if fast.Code != http.StatusOK {
		t.Fatalf("fast build failed: %d %s", fast.Code, fast.Body)
	}
	resp := readResponse(t, handler, bytes.NewReader(fast.Body.Bytes()))
	pdf := resp.entries["output.pdf"]
	// latexmk names out/ relatively, and so does the fast pass, since pdfTeX
	// derives the PDF's /ID from that name.
	if want := "%PDF-1.5 fast 1765000000 out\n"; string(pdf) != want {
		t.Fatalf("PDF = %q, want %q", pdf, want)
	}
	sum := sha256.Sum256(pdf)
	if resp.result.PDFSha256 != hex.EncodeToString(sum[:]) {
		t.Fatalf("pdfSha256 = %q, want the PDF's", resp.result.PDFSha256)
	}
}
