package latexlog

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func lines(text ...string) string { return strings.Join(text, "\n") }

func at(diagnostics []Diagnostic) [][2]any {
	var result [][2]any
	for _, d := range diagnostics {
		result = append(result, [2]any{d.Path, int(d.Line)})
	}
	return result
}

func expect(t *testing.T, got, want []Diagnostic) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		g, _ := json.MarshalIndent(got, "", " ")
		w, _ := json.MarshalIndent(want, "", " ")
		t.Errorf("got %s\nwant %s", g, w)
	}
}

func TestTracksTheOpenFile(t *testing.T) {
	log := lines(
		"(./main.tex (/usr/share/texmf/tex/latex/base/article.cls",
		"Document Class: article 2024/06/29 v1.4n Standard LaTeX document class",
		"(/usr/share/texmf/tex/latex/base/size10.clo)) (./main.aux)",
		"(./sections/intro.tex",
		"LaTeX Warning: Reference `a' on page 1 undefined on input line 3.",
		")",
		"LaTeX Warning: Reference `b' on page 1 undefined on input line 9.",
		")",
	)
	want := [][2]any{{"sections/intro.tex", 3}, {"main.tex", 9}}
	if got := at(Parse(log, Options{})); !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestReportsPathsThroughTheResolver(t *testing.T) {
	log := lines(
		"(./main.tex (/usr/share/texmf/tex/latex/foo/foo.sty",
		"Package foo Warning: Something odd on input line 12.",
		")",
		"LaTeX Warning: Reference `b' on page 1 undefined on input line 9.",
		")",
	)
	got := Parse(log, Options{Resolve: NewResolver([]string{"main.tex"}, "")})
	if want := [][2]any{{"", 12}, {"main.tex", 9}}; !reflect.DeepEqual(at(got), want) {
		t.Errorf("got %v, want %v", at(got), want)
	}
	if got[0].Package != "foo" {
		t.Errorf("package %q", got[0].Package)
	}
}

func TestUsesTheMainFileWhenTheStartIsCutOff(t *testing.T) {
	log := lines("ers) ) )", "! Undefined control sequence.", "l.42 \\foo", "          ")
	expect(t, Parse(log, Options{MainFile: "main.tex"}), []Diagnostic{{
		Severity: Error, Kind: KindError, Source: TeX, Message: "Undefined control sequence.",
		Path: "main.tex", Line: 42, Context: "\\foo",
	}})
}

func TestSkipsDocumentTextInContextsAndBoxes(t *testing.T) {
	log := lines(
		"(./main.tex (./a.tex",
		"! Undefined control sequence.",
		"<argument> (unbalanced \\foo",
		"                          ",
		"l.3 \\section{(unbalanced \\foo}",
		"                              ",
		"",
		"Overfull \\hbox (1.0pt too wide) in paragraph at lines 5--6",
		"[]\\OT1/cmr/m/n/10 text (with a paren",
		"",
		")",
		"LaTeX Warning: Reference `b' on page 1 undefined on input line 9.",
	)
	want := [][2]any{{"a.tex", 3}, {"a.tex", 5}, {"main.tex", 9}}
	if got := at(Parse(log, Options{})); !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestJoinsContinuationLines(t *testing.T) {
	log := lines(
		"(./main.tex",
		"Package hyperref Warning: Token not allowed in a PDF string (Unicode):",
		"(hyperref)                removing `\\textbf' on input line 7.",
		"",
	)
	expect(t, Parse(log, Options{}), []Diagnostic{{
		Severity: Warning, Kind: KindWarning, Source: TeX,
		Message: "Package hyperref Warning: Token not allowed in a PDF string (Unicode): removing `\\textbf' on input line 7.",
		Path:    "main.tex", Line: 7, Package: "hyperref",
	}})
}

func TestUnwrapsLinesTeXBrokeAt79Columns(t *testing.T) {
	message := "LaTeX Warning: Reference `a-very-long-label-name-that-goes-past-the-end' on page 1 undefined on input line 4."
	wrapped := []string{message[:79], message[79:]}
	log := lines(append(append([]string{"(./main.tex"}, wrapped...), ")")...)
	if got := Parse(log, Options{})[0].Message; got != message {
		t.Errorf("unwrapped: %q", got)
	}
	// Unless told otherwise.
	if got := Parse(log, Options{LineWidth: -1})[0].Message; got != wrapped[0] {
		t.Errorf("not unwrapped: %q", got)
	}
}

func TestLeavesLogsWithLongerLinesAsTheyAre(t *testing.T) {
	long := "LaTeX Warning: Reference `" + strings.Repeat("x", 80) + "' on page 1 undefined on input line 4."
	exact := "Package foo Warning: " + strings.Repeat("y", 58)
	if len(exact) != 79 {
		t.Fatal(len(exact))
	}
	var messages []string
	for _, d := range Parse(lines("(./main.tex", long, exact, "Package foo Warning: next", ")"), Options{}) {
		messages = append(messages, d.Message)
	}
	want := []string{long, exact, "Package foo Warning: next"}
	if !reflect.DeepEqual(messages, want) {
		t.Errorf("got %q", messages)
	}
}

func TestReadsWindowsLineEndings(t *testing.T) {
	got := Parse("(./main.tex\r\n! Missing $ inserted.\r\nl.3 x_\r\n      1\r\n)", Options{})[0]
	if got.Line != 3 || got.Context != "x_1" {
		t.Errorf("%+v", got)
	}
}

func TestRemovesDuplicatesFromTheConsoleAndTheTranscript(t *testing.T) {
	failure := lines("./main.tex:3: Undefined control sequence.", "l.3 \\foo", "")
	if got := Parse(lines(failure, failure), Options{}); len(got) != 1 {
		t.Errorf("%d diagnostics", len(got))
	}
}

func TestReportsMissingInputFilesButNotAuxiliaryOnes(t *testing.T) {
	log := lines("(./main.tex", "No file main.toc.", "No file chapter.tex.", ")")
	expect(t, Parse(log, Options{}), []Diagnostic{{
		Severity: Warning, Kind: MissingFile, Source: TeX, Message: "No file chapter.tex.",
		Path: "main.tex", Missing: "chapter.tex",
	}})
}

func TestIgnoresPdfTeXsClosingRemark(t *testing.T) {
	log := lines(
		"(./main.tex",
		"./main.tex:4: Emergency stop.",
		"l.4 \\begin",
		"          {document}",
		"!  ==> Fatal error occurred, no output PDF file produced!",
	)
	got := Parse(log, Options{})
	if len(got) != 1 || got[0].Message != "Emergency stop." {
		t.Errorf("%+v", got)
	}
}

func TestReadsBibTeXWarningsWithALocation(t *testing.T) {
	log := lines(
		`Warning--string name "jan" is undefined`,
		"--line 4 of file refs.bib",
		"Repeated entry---line 9 of file refs.bib",
		" : @article{knuth",
		" :              ,",
		"I'm skipping whatever remains of this entry",
		"I couldn't open database file nothere.bib",
	)
	expect(t, Parse(log, Options{}), []Diagnostic{
		{Severity: Warning, Kind: KindWarning, Source: BibTeX, Message: `string name "jan" is undefined`, Path: "refs.bib", Line: 4},
		{Severity: Error, Kind: KindError, Source: BibTeX, Message: "Repeated entry", Path: "refs.bib", Line: 9},
		{Severity: Error, Kind: MissingFile, Source: BibTeX, Message: "I couldn't open database file nothere.bib", Missing: "nothere.bib"},
	})
}

func TestReadsBibersConsoleOutput(t *testing.T) {
	log := lines(
		"INFO - Found BibTeX data source 'refs.bib'",
		"WARN - Datamodel: Entry 'x' (refs.bib): Invalid field 'publisher' for entrytype 'article'",
		"WARN - I didn't find a database entry for 'nothere' (section 0)",
	)
	expect(t, Parse(log, Options{}), []Diagnostic{
		{Severity: Warning, Kind: KindWarning, Source: Biber, Path: "refs.bib",
			Message: "Datamodel: Entry 'x' (refs.bib): Invalid field 'publisher' for entrytype 'article'"},
		{Severity: Warning, Kind: UndefinedCitation, Source: Biber,
			Message: "I didn't find a database entry for 'nothere' (section 0)"},
	})
}

// latexmk prints Biber's messages after "Biber error: " and "Biber warning: ",
// before Biber's own "[<pid>] <where>> " prefix.
func TestReadsBibersMessagesFromLatexmk(t *testing.T) {
	log := lines(
		"Sources for biber",
		"  refs.bib",
		"  out/main.bcf",
		"Latexmk: Run number 1 of rule 'biber out/main'",
		`Biber error: [166] Utils.pm:479> ERROR - BibTeX subsystem: /tmp/biber_tmp_5AVO/8fe4c9854184545302f21ebf0d47516c_13.utf8, line 15, syntax error: found "author", expected ","`,
		"Biber warning: [3210] Biber.pm:132> WARN - I didn't find a database entry for 'nothere' (section 0)",
		"Latexmk: Error return from 'biber out/main'",
	)
	expect(t, Parse(log, Options{}), []Diagnostic{
		{Severity: Error, Kind: KindError, Source: Biber, Path: "refs.bib", Line: 15,
			Message: `BibTeX subsystem: refs.bib, line 15, syntax error: found "author", expected ","`},
		{Severity: Warning, Kind: UndefinedCitation, Source: Biber,
			Message: "I didn't find a database entry for 'nothere' (section 0)"},
	})
}

func TestDoesNotGuessBetweenSeveralBibliographies(t *testing.T) {
	log := lines(
		"Sources for biber",
		"  a.bib",
		"  b.bib",
		"  out/main.bcf",
		`Biber error: [1] Utils.pm:479> ERROR - BibTeX subsystem: /tmp/x/ab_1.utf8, line 3, syntax error`,
	)
	got := Parse(log, Options{})
	if len(got) != 1 || got[0].Path != "" || got[0].Line != 3 {
		t.Errorf("%+v", got)
	}
}

func TestAddsHintsWhenAsked(t *testing.T) {
	log := lines("./main.tex:3: Missing $ inserted.", "l.3 x_", "      1")
	if hint := Parse(log, Options{})[0].Hint; hint != 0 {
		t.Errorf("hint %q", hint)
	}
	if hint := Parse(log, Options{Hints: true})[0].Hint; hint != hintFor("Missing $ inserted.") || hint == 0 {
		t.Errorf("hint %q", hint)
	}
}

func TestHintFor(t *testing.T) {
	for _, message := range []string{
		"Undefined control sequence.",
		"Missing $ inserted.",
		"LaTeX Error: Environment foo undefined.",
		"LaTeX Error: File `foo.sty' not found.",
		"Misplaced alignment tab character &.",
	} {
		if hintFor(message) == 0 {
			t.Errorf("no hint for %q", message)
		}
	}
	if hint := hintFor("Something else"); hint != 0 {
		t.Errorf("hint %q", hint)
	}
}

func TestResolver(t *testing.T) {
	resolve := NewResolver([]string{"thesis/main.tex", "thesis/chapters/intro.tex", "notes.tex", "a/x.tex", "b/x.tex"}, "thesis/main.tex")
	for path, want := range map[string]string{
		"./chapters/intro.tex":                        "thesis/chapters/intro.tex",
		"../notes.tex":                                "notes.tex",
		`"./chapters/intro.tex"`:                      "thesis/chapters/intro.tex",
		"/tmp/build/source/thesis/chapters/intro.tex": "thesis/chapters/intro.tex",
		"chapters/intro":                              "thesis/chapters/intro.tex",
		"/build/a/x":                                  "a/x.tex",
		"/usr/share/texmf/tex/latex/base/article.cls": "",
		"../../etc/passwd":                            "",
		"/build/x":                                    "",
	} {
		got, ok := resolve(path)
		if got != want || ok != (want != "") {
			t.Errorf("%q: %q, %v", path, got, ok)
		}
	}
}

func TestLimitKeepsErrorsFirstInLogOrder(t *testing.T) {
	var all []Diagnostic
	for i := 0; i < 10; i++ {
		severity, kind := Warning, UndefinedReference
		switch {
		case i%5 == 4:
			severity, kind = Error, KindError
		case i%5 == 0:
			severity, kind = Info, BadBox
		}
		all = append(all, Diagnostic{Severity: severity, Kind: kind, Line: int32(i + 1)})
	}
	kept, omitted := Limit(all, 5, 1<<20)
	var lines []int32
	for _, d := range kept {
		lines = append(lines, d.Line)
	}
	// Both errors, then the first three warnings, in the log's order.
	if want := []int32{2, 3, 4, 5, 10}; !reflect.DeepEqual(lines, want) {
		t.Errorf("kept %v, want %v", lines, want)
	}
	if want := map[string]int{"undefined-reference": 3, "bad-box": 2}; !reflect.DeepEqual(omitted, want) {
		t.Errorf("omitted %v, want %v", omitted, want)
	}
	if kept, omitted := Limit(all, 10, 1<<20); len(kept) != 10 || omitted != nil {
		t.Errorf("%d kept, %v omitted", len(kept), omitted)
	}
}

func TestLimitStopsAtTheByteLimitWithoutSkippingToWarnings(t *testing.T) {
	big := func(severity Severity, line int32) Diagnostic {
		return Diagnostic{Severity: severity, Kind: kindOf(severity), Line: line, Message: strings.Repeat("x", 1000)}
	}
	all := []Diagnostic{big(Warning, 1), big(Error, 2), big(Error, 3), big(Warning, 4), {Severity: Error, Kind: KindError, Line: 5}}
	// Room for two of the big ones: the errors, and then no warning, though the
	// last error is small and would fit.
	kept, omitted := Limit(all, 100, 2*encodedSize(all[:1])+50)
	var lines []int32
	for _, d := range kept {
		lines = append(lines, d.Line)
	}
	if want := []int32{2, 3}; !reflect.DeepEqual(lines, want) {
		t.Errorf("kept %v, want %v", lines, want)
	}
	if want := map[string]int{"warning": 2, "error": 1}; !reflect.DeepEqual(omitted, want) {
		t.Errorf("omitted %v, want %v", omitted, want)
	}
}

func TestShorten(t *testing.T) {
	diagnostics := []Diagnostic{{Message: strings.Repeat("あ", 100), Context: "short", Path: strings.Repeat("p", 500)}}
	Shorten(diagnostics, 10)
	got := diagnostics[0]
	if got.Message != "あああ…" || got.Context != "short" || len(got.Path) != 500 {
		t.Errorf("%+v", got)
	}
}

func TestEncodesJSON(t *testing.T) {
	diagnostics := []Diagnostic{{
		Severity: Error, Kind: KindError, Source: TeX, Message: "A \"quoted\" \\ line\nwith\ttabs, <b> &   \x01 \xff",
		Path: "a.tex", Line: 3, EndLine: 4, Package: "p", Missing: "m", Context: "c", Hint: 1,
	}, {Severity: Info, Kind: BadBox, Source: TeX, Message: "x"}}
	encoded := AppendJSON(nil, diagnostics)
	var decoded []map[string]any
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatalf("%v: %s", err, encoded)
	}
	if want := "A \"quoted\" \\ line\nwith\ttabs, <b> &   \x01 �"; decoded[0]["message"] != want {
		t.Errorf("message %q", decoded[0]["message"])
	}
	if decoded[0]["line"] != float64(3) || decoded[0]["endLine"] != float64(4) || decoded[0]["hint"] != Hint(1).String() {
		t.Errorf("%v", decoded[0])
	}
	if _, has := decoded[1]["path"]; has || len(decoded[1]) != 4 {
		t.Errorf("%v", decoded[1])
	}
	if string(AppendJSON(nil, nil)) != "[]" {
		t.Error("no diagnostics isn't []")
	}
}
