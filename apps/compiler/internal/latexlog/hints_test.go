package latexlog

import (
	"encoding/json"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// The regular expressions the hand-written matchers in hints.go replace, from
// the TypeScript parser, in the same order. Each matcher must agree with its
// expression on every message.
var hintPatterns = []string{
	`Undefined control sequence`,
	`Missing \$ inserted`,
	`Display math should end with \$\$`,
	`Environment (\S+) undefined`,
	`\\begin\{[^}]*\} on input line \d+ ended by \\end\{`,
	`\\begin\{document\} ended by \\end\{`,
	`Missing \\begin\{document\}`,
	`Missing \} inserted|Extra \}, or forgotten|Too many \}'s|Missing \{ inserted`,
	`Paragraph ended before \\\S+ was complete`,
	`Runaway argument`,
	`Misplaced alignment tab character &`,
	`Extra alignment tab has been changed to \\cr`,
	`There's no line here to end`,
	`Double (?:super|sub)script`,
	"File `[^']+\\.(?:sty|cls)' not found",
	"File `[^']+' not found|I can't find file|No file \\S+\\.tex\\b",
	`The font "[^"]+" cannot be found|Font \S+ .*not loadable`,
	`Option clash for package`,
	`Command \\\S+ already defined`,
	`Can be used only in preamble`,
	`Illegal unit of measure`,
	`Missing number, treated as zero`,
	`Lonely \\item`,
	`Citation .* undefined|didn't find a database entry`,
	`Reference .* undefined`,
	`Label .* multiply defined`,
	`Overfull \\hbox`,
	`Emergency stop|job aborted`,
}

func TestHintsMatchTheirRegularExpressions(t *testing.T) {
	if len(hintPatterns) != len(hints) {
		t.Fatalf("%d patterns, %d hints", len(hintPatterns), len(hints))
	}
	expressions := make([]*regexp.Regexp, len(hintPatterns))
	for i, pattern := range hintPatterns {
		expressions[i] = regexp.MustCompile(pattern)
	}
	reference := func(message string) int {
		for i, expression := range expressions {
			if expression.MatchString(message) {
				return i
			}
		}
		return -1
	}
	actual := func(message string) int {
		for i := range hints {
			if hints[i].matches(message) {
				return i
			}
		}
		return -1
	}

	// Every message in the golden files, and the near misses of a few.
	var messages []string
	seen := map[string]bool{}
	digits := regexp.MustCompile(`[0-9]`)
	names, _ := filepath.Glob(filepath.Join(testdata, "golden", "*.json*"))
	for _, name := range names {
		// A bad box says the same a thousand times.
		if strings.Contains(name, "bad-boxes") {
			continue
		}
		relative, _ := filepath.Rel(testdata, name)
		var golden goldenFile
		if err := json.Unmarshal(readData(t, relative), &golden); err != nil {
			t.Fatal(err)
		}
		for _, c := range golden.Cases {
			// The same messages, with hints or wrapped.
			if c.Hints || strings.HasSuffix(c.Name, ".wrapped") {
				continue
			}
			var diagnostics []struct{ Message string }
			if err := json.Unmarshal(c.Diagnostics, &diagnostics); err != nil {
				t.Fatal(err)
			}
			for _, d := range diagnostics {
				// The expressions ask only for some digits, so messages that differ
				// in their digits are one.
				shape := digits.ReplaceAllString(d.Message, "0")
				if !seen[shape] {
					seen[shape] = true
					messages = append(messages, d.Message)
				}
			}
		}
	}
	messages = append(messages,
		"", "Undefined", "Environment undefined", "Environment  undefined", "Environment x undefined",
		"Environment x y undefined", `\begin{x} on input line 3 ended by \end{y}`, `\begin{x} on input line  ended by \end{y}`,
		`\begin{x on input line 3 ended by \end{y}`, `\begin{x}} on input line 3 ended by \end{y}`,
		"Paragraph ended before \\foo was complete", "Paragraph ended before \\ was complete",
		"File `.sty' not found", "File `a.sty' not found", "File `a.cls' not found.", "File `a.clsx' not found",
		"File `a.sty not found", "LaTeX Error: File `a.sty' not found. File `b.tex' not found",
		"File `a' not found", "File `' not found", "File `a' not found File `b.sty' not found",
		"No file x.tex.", "No file x.texx.", "No file .tex.", "No file a b.tex.", "No file x.tex_y.", "No file a.tex.b.tex",
		`The font "x" cannot be found`, `The font "" cannot be found`, "Font \\x=y not loadable: Metric",
		"Font x not loadable", "Font x y not loadable", "Font  x not loadable", "Font x  not loadable",
		"Citation `a' on page 1 undefined", "Citation  undefined", "Citation undefined",
		"Reference `a' undefined", "Reference  undefined", "Label `a' multiply defined", "Label  multiply defined",
		"Label  multiply  defined", "Command \\x already defined", "Command \\ already defined",
		"Double superscript", "Double subscript", "Double script", "Missing } inserted", "Extra }, or forgotten \\endgroup",
		"There's no line here to end", "job aborted", "Emergency stop.",
	)
	for _, message := range messages {
		if want, got := reference(message), actual(message); want != got {
			t.Errorf("%q: the regular expressions give hint %d, the matchers %d", message, want, got)
		}
		// And with a line break in it, which "." doesn't cross.
		broken := strings.Replace(message, " ", "\n", 1)
		if want, got := reference(broken), actual(broken); want != got {
			t.Errorf("%q: %d vs %d", broken, want, got)
		}
	}
	t.Logf("%d messages", len(messages))
}
