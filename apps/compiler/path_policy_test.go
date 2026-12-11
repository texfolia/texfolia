package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSharedPathPolicy(t *testing.T) {
	raw, err := os.ReadFile("../../fixtures/compiler/path-policy.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixtures struct {
		MaxProjectFiles  int
		FileLimitMessage string
		Paths            []struct {
			Path     string
			Source   bool
			Artifact bool
		}
	}
	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}
	if maxSourceFiles != fixtures.MaxProjectFiles || tooManyFiles != fixtures.FileLimitMessage {
		t.Fatalf("compiler file limit differs from fixture: %d, %q", maxSourceFiles, tooManyFiles)
	}
	for _, fixture := range fixtures.Paths {
		t.Run(fixture.Path, func(t *testing.T) {
			if validPath(fixture.Path) != fixture.Artifact {
				t.Fatalf("artifact policy differs for %q", fixture.Path)
			}
			if sourcePath(fixture.Path) != fixture.Source {
				t.Fatalf("source policy differs for %q", fixture.Path)
			}
			err := checkFiles("main.tex", []savedFile{{path: "main.tex"}, {path: fixture.Path}})
			if (err == nil) != fixture.Source {
				t.Fatalf("project parser differs for %q: %v", fixture.Path, err)
			}
			if !fixture.Source {
				return
			}
			target := filepath.Join(t.TempDir(), fixture.Path)
			if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(target, []byte("source"), 0600); err != nil {
				t.Fatalf("accepted path cannot be stored: %v", err)
			}
		})
	}
}

func TestMaximumMainFilenameGeneratedArtifacts(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	for _, main := range []string{strings.Repeat("a", 236) + ".tex", strings.Repeat("é", 118) + ".tex"} {
		request := sources(map[string]string{main: "long-name"})
		request.job.MainFile = main
		response := request.send(t, handler)
		if response.Code != 200 {
			t.Fatalf("maximum main filename failed: %s", response.Body.String())
		}
		readResponse(t, handler, response.Body).artifact(t, strings.TrimSuffix(main, ".tex")+".synctex.gz")
	}
}
