package main

import (
	"encoding/json"
	"strings"
	"testing"
	"unicode/utf8"
)

// What a build's diagnostics say, whatever the build's log has been cut to.
type wireDiagnostic struct {
	Severity string `json:"severity"`
	Kind     string `json:"kind"`
	Source   string `json:"source"`
	Message  string `json:"message"`
	Path     string `json:"path"`
	Line     int    `json:"line"`
	Hint     string `json:"hint"`
	Context  string `json:"context"`
}

func diagnosticsOf(t *testing.T, entry resultEntry) []wireDiagnostic {
	t.Helper()
	if entry.Diagnostics == nil {
		t.Fatal("the result has no diagnostics")
	}
	var diagnostics []wireDiagnostic
	if err := json.Unmarshal(entry.Diagnostics, &diagnostics); err != nil {
		t.Fatalf("%v: %s", err, entry.Diagnostics)
	}
	return diagnostics
}

func TestBuildsReturnDiagnosticsFromTheLogAndLatexmksOutput(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	response := source("warns").send(t, handler)
	if response.Code != 200 {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	got := diagnosticsOf(t, readResponse(t, handler, response.Body).result)
	if len(got) != 2 {
		t.Fatalf("%+v", got)
	}
	// Latexmk's output, where Biber's errors are, comes before TeX's log.
	if got[0].Source != "biber" || got[0].Severity != "error" || got[0].Line != 4 {
		t.Errorf("Biber's error is %+v", got[0])
	}
	if got[1].Kind != "undefined-reference" || got[1].Path != "main.tex" || got[1].Line != 3 || got[1].Hint == "" {
		t.Errorf("the warning is %+v", got[1])
	}
	if timing := responseTiming(t, response); timing.LogParseMs == nil {
		t.Error("the log's parse time isn't in the timing")
	}
}

func TestFailedBuildsReturnDiagnosticsToo(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	response := source("errors").send(t, handler)
	if response.Code != 422 {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	got := diagnosticsOf(t, readResponse(t, handler, response.Body).result)
	if len(got) != 1 || got[0].Severity != "error" || got[0].Path != "main.tex" || got[0].Line != 5 || got[0].Context != `\foo` {
		t.Errorf("%+v", got)
	}
}

func TestTimedOutBuildsReturnDiagnosticsToo(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	response := source("timeout").with(func(c *compileRequest) { c.timeoutMs = 300 }).send(t, handler)
	if response.Code != 408 {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	got := diagnosticsOf(t, readResponse(t, handler, response.Body).result)
	if len(got) != 1 || got[0].Line != 5 {
		t.Errorf("%+v", got)
	}
}

func TestEveryBuildListsItsDiagnostics(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	response := source("hello").send(t, handler)
	if response.Code != 200 {
		t.Fatalf("%d", response.Code)
	}
	// None is an empty list, so that no diagnostics isn't a build without them.
	if entry := readResponse(t, handler, response.Body).result; string(entry.Diagnostics) != "[]" {
		t.Errorf("diagnostics %s", entry.Diagnostics)
	}
}

func TestTheRawLogIsCutButTheDiagnosticsReadTheWholeLog(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	response := source("midlog").send(t, handler)
	if response.Code != 200 {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
	parsed := readResponse(t, handler, response.Body)
	if len(parsed.result.Log) > maxLogBytes+len("\n…\n") || !strings.Contains(parsed.result.Log, "\n…\n") || !utf8.ValidString(parsed.result.Log) {
		t.Errorf("the log is %d bytes, or isn't cut in two: %.80q", len(parsed.result.Log), parsed.result.Log)
	}
	if strings.Contains(parsed.result.Log, "Undefined control sequence") {
		t.Error("the error is in the cut-out middle, which the log was to lose")
	}
	got := diagnosticsOf(t, parsed.result)
	if len(got) != 1 || got[0].Line != 7 || got[0].Path != "main.tex" {
		t.Errorf("the error in the middle of the log is lost: %+v", got)
	}
	// The log is saved whole.
	if raw := parsed.artifact(t, "main.log"); len(raw) < 800000 {
		t.Errorf("the saved log is %d bytes", len(raw))
	}
}

func TestDiagnosticsAreLimitedErrorsFirst(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	response := source("many").send(t, handler)
	if response.Code != 200 {
		t.Fatalf("%d", response.Code)
	}
	parsed := readResponse(t, handler, response.Body)
	got := diagnosticsOf(t, parsed.result)
	if len(got) != maxDiagnostics {
		t.Fatalf("%d diagnostics", len(got))
	}
	// The error is the log's last, and still there; the warnings it displaced are
	// counted.
	if last := got[len(got)-1]; last.Severity != "error" || last.Line != 9 {
		t.Errorf("last is %+v", last)
	}
	if want := 1500 + 1 - maxDiagnostics; parsed.result.OmittedDiagnostics["undefined-reference"] != want {
		t.Errorf("omitted %v, want %d", parsed.result.OmittedDiagnostics, want)
	}
}

func TestCutLog(t *testing.T) {
	short := strings.Repeat("a", 100)
	if cutLog(short, 100) != short {
		t.Error("a log that fits was cut")
	}
	// Characters of three bytes, cut where bytes end mid-character.
	long := strings.Repeat("あ", 1000)
	for max := 100; max < 106; max++ {
		cut := cutLog(long, max)
		if !utf8.ValidString(cut) || len(cut) > max+len("\n…\n") || !strings.Contains(cut, "\n…\n") {
			t.Errorf("max %d: %d bytes, valid %v", max, len(cut), utf8.ValidString(cut))
		}
	}
}

func TestParseLogNamesProjectFiles(t *testing.T) {
	p := project{mainFile: "thesis/main.tex", files: map[string]string{"thesis/main.tex": "", "thesis/chapters/one.tex": ""}}
	built, _ := parseLog([]string{
		"  latexmk says  ",
		"(./main.tex (./chapters/one.tex\n! Undefined control sequence.\nl.2 \\x\n   \n) (/usr/share/texlive/tex/latex/base/article.cls\nLaTeX Warning: Something on input line 4.\n))",
	}, p)
	var paths []string
	for _, d := range built.diagnostics {
		paths = append(paths, d.Path+":"+d.Message)
	}
	want := []string{"thesis/chapters/one.tex:Undefined control sequence.", ":LaTeX Warning: Something on input line 4."}
	if strings.Join(paths, "|") != strings.Join(want, "|") {
		t.Errorf("got %q, want %q", paths, want)
	}
	if !strings.HasPrefix(built.log, "latexmk says\n(./main.tex") {
		t.Errorf("log %.60q", built.log)
	}
}
