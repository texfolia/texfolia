package main

import (
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

func TestInlineCompileReturnsOutputsAndWipesWorkspace(t *testing.T) {
	handler, work, _ := testEngine(t, 1)
	assertWorkspaceRemoved := func() {
		t.Helper()
		if _, err := os.Stat(filepath.Join(work, "slot-0")); !os.IsNotExist(err) {
			t.Fatalf("inline workspace still present: %v", err)
		}
	}
	request := source("outputs")
	request.files = nil
	request.job.InlineSources = []inlineSource{{Path: "main.tex", Content: []byte("outputs")}}
	response := request.send(t, handler)
	result := readResponse(t, handler, response.Body)
	if response.Code != http.StatusOK || result.result.ExitCode == nil || *result.result.ExitCode != 0 ||
		string(result.entries["output.pdf"]) != "%PDF-1.5" ||
		string(result.entries["output.log"]) != "transcript\n" || len(result.result.Files) != 0 {
		t.Fatalf("unexpected inline compile result: code %d, result %+v", response.Code, result.result)
	}
	assertWorkspaceRemoved()
	if warm, _, available := handler.scheduler.tryAcquireForPrewarm("another-project"); !available {
		t.Fatal("wiped slot is still unavailable for prewarm")
	} else {
		handler.scheduler.release(warm, true)
	}

	request.job.InlineSources[0].Content = []byte("bad")
	response = request.send(t, handler)
	if response.Code != http.StatusUnprocessableEntity || response.Header().Get("X-Compile-Exit-Code") != "12" ||
		!strings.Contains(response.Body.String(), "undefined control sequence") ||
		!strings.Contains(response.Body.String(), "invalidcommand") {
		t.Fatalf("unexpected inline compile failure: code %d, body %s", response.Code, response.Body)
	}
	assertWorkspaceRemoved()
}

func TestInlineCompileRejectsConflictingSources(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	request := source("outputs")
	request.job.InlineSources = []inlineSource{{Path: "main.tex", Content: []byte("outputs")}}
	if response := request.send(t, handler); response.Code != http.StatusBadRequest {
		t.Fatalf("mixed sources returned %d", response.Code)
	}
	request.files = nil
	request.job.InlineSources = append(request.job.InlineSources, inlineSource{Path: "main.tex/sub", Content: []byte{}})
	if response := request.send(t, handler); response.Code != http.StatusBadRequest {
		t.Fatalf("conflicting paths returned %d", response.Code)
	}
}

func TestTeXProcessCannotOpenNetworkSocket(t *testing.T) {
	open := func(mode string) ([]byte, error) {
		return exec.Command(limiter, "probe-network-socket", mode).CombinedOutput()
	}
	if out, err := open("unrestricted"); err != nil {
		t.Fatalf("socket probe failed without a sandbox: %s (%v)", out, err)
	}
	if out, err := open("restricted"); err == nil || string(out) != syscall.EPERM.Error() {
		t.Fatalf("expected the sandbox to reject socket creation: %s (%v)", out, err)
	}
}
