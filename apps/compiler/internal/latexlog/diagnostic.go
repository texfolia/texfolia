// Package latexlog turns the output of TeX, BibTeX and Biber into diagnostics:
// what went wrong, where, and what to do about it.
//
// It reads pdfLaTeX, XeLaTeX and LuaLaTeX transcripts (main.log), wrapped or
// not, with or without -file-line-error, with latexmk's output and any BibTeX
// or Biber output mixed in. The compiler runs it on every build's whole log.
//
// It's written for speed: no regular expressions, which a log's thousands of
// lines make slow; hand-written matchers that dispatch on a line's first
// bytes; and an encoder for the JSON the compiler sends.
package latexlog

import (
	"slices"
	"strconv"
	"unicode/utf8"
)

// Severities.
const (
	Error   = "error"
	Warning = "warning"
	Info    = "info"
)

// Diagnostic is one message from the log. The JSON names are the wire format
// of the compiler's result and of @texfolia/contracts.
type Diagnostic struct {
	Severity string
	// Kind is "error", "warning", "bad-box", "missing-file", "missing-package",
	// "missing-font", "missing-character", "undefined-reference" or
	// "undefined-citation".
	Kind string
	// Source is the program whose message it is: "tex", "bibtex" or "biber".
	Source string
	// Message is on one line, with continuation lines joined.
	Message string
	// Path is the file the message is about: the project's name for it, or
	// the path as the log prints it when there's no resolver. Empty when the
	// resolver rejects the file, or the log doesn't say.
	Path string
	// Line is the 1-based line in Path, or 0 when the log doesn't say.
	Line int
	// EndLine is the last line of a range, such as a bad box's paragraph, or 0.
	EndLine int
	// Package is the package or class that reported the message.
	Package string
	// Missing is, for missing files, packages and fonts, the name TeX looked for.
	Missing string
	// Context is, for TeX errors, the source text up to where TeX stopped reading.
	Context string
	// Hint is a plain-language explanation of common messages.
	Hint string
}

const hex = "0123456789abcdef"

// appendString appends s as a JSON string. Invalid UTF-8 becomes U+FFFD.
func appendString(out []byte, s string) []byte {
	out = append(out, '"')
	start := 0
	for i := 0; i < len(s); {
		c := s[i]
		if c >= 0x20 && c != '"' && c != '\\' && c < utf8.RuneSelf {
			i++
			continue
		}
		if c < utf8.RuneSelf {
			out = append(out, s[start:i]...)
			switch c {
			case '"', '\\':
				out = append(out, '\\', c)
			case '\n':
				out = append(out, '\\', 'n')
			case '\r':
				out = append(out, '\\', 'r')
			case '\t':
				out = append(out, '\\', 't')
			default:
				out = append(out, '\\', 'u', '0', '0', hex[c>>4], hex[c&0xf])
			}
			i++
			start = i
			continue
		}
		r, size := utf8.DecodeRuneInString(s[i:])
		if r == utf8.RuneError && size == 1 {
			out = append(out, s[start:i]...)
			out = append(out, "�"...)
			i++
			start = i
			continue
		}
		i += size
	}
	out = append(out, s[start:]...)
	return append(out, '"')
}

func appendField(out []byte, name, value string) []byte {
	out = append(out, ',', '"')
	out = append(out, name...)
	out = append(out, '"', ':')
	return appendString(out, value)
}

func appendNumber(out []byte, name string, value int) []byte {
	out = append(out, ',', '"')
	out = append(out, name...)
	out = append(out, '"', ':')
	return strconv.AppendInt(out, int64(value), 10)
}

// AppendJSON appends the diagnostics as a JSON array. Fields a diagnostic
// doesn't have are left out.
func AppendJSON(out []byte, diagnostics []Diagnostic) []byte {
	out = slices.Grow(out, encodedSize(diagnostics))
	out = append(out, '[')
	for i := range diagnostics {
		d := &diagnostics[i]
		if i > 0 {
			out = append(out, ',')
		}
		out = append(out, `{"severity":`...)
		out = appendString(out, d.Severity)
		out = appendField(out, "kind", d.Kind)
		out = appendField(out, "source", d.Source)
		out = appendField(out, "message", d.Message)
		if d.Path != "" {
			out = appendField(out, "path", d.Path)
		}
		if d.Line != 0 {
			out = appendNumber(out, "line", d.Line)
		}
		if d.EndLine != 0 {
			out = appendNumber(out, "endLine", d.EndLine)
		}
		for _, field := range [...]struct{ name, value string }{
			{"package", d.Package}, {"missing", d.Missing}, {"context", d.Context}, {"hint", d.Hint},
		} {
			if field.value != "" {
				out = appendField(out, field.name, field.value)
			}
		}
		out = append(out, '}')
	}
	return append(out, ']')
}

// encodedSize is about what AppendJSON appends, so it grows its buffer once.
func encodedSize(diagnostics []Diagnostic) int {
	size := 2
	for i := range diagnostics {
		d := &diagnostics[i]
		// The field names, quotes, commas and numbers.
		size += 110 + len(d.Severity) + len(d.Kind) + len(d.Source) + len(d.Message) + len(d.Path) +
			len(d.Package) + len(d.Missing) + len(d.Context) + len(d.Hint)
	}
	return size
}

func severityRank(severity string) int {
	switch severity {
	case Error:
		return 0
	case Warning:
		return 1
	}
	return 2
}

// Shorten cuts the long fields of diagnostics to max bytes, with an ellipsis.
// A message TeX wraps at 10,000 columns can be hundreds of KiB with its
// continuation lines; real ones are a line or two. It changes the diagnostics
// it's given.
func Shorten(diagnostics []Diagnostic, max int) {
	cut := func(s string) string {
		if len(s) <= max {
			return s
		}
		end := max
		for end > 0 && !utf8.RuneStart(s[end]) {
			end--
		}
		return s[:end] + "…"
	}
	for i := range diagnostics {
		d := &diagnostics[i]
		d.Message, d.Context, d.Missing, d.Package = cut(d.Message), cut(d.Context), cut(d.Missing), cut(d.Package)
	}
}

// Limit keeps the diagnostics that fit in maxCount and in maxBytes of JSON, in
// the log's order. Errors come first, then warnings, then info: what it keeps
// of a severity is the start of the log's, as the first problems cause the later
// ones. It stops at the first diagnostic that doesn't fit, so no warning takes
// an error's place. It counts the diagnostics it left out, by kind.
func Limit(diagnostics []Diagnostic, maxCount, maxBytes int) (kept []Diagnostic, omitted map[string]int) {
	if len(diagnostics) <= maxCount && encodedSize(diagnostics) <= maxBytes {
		return diagnostics, nil
	}
	keep := make([]bool, len(diagnostics))
	count, size := 0, 0
fill:
	for rank := range 3 {
		for i := range diagnostics {
			if severityRank(diagnostics[i].Severity) != rank {
				continue
			}
			cost := encodedSize(diagnostics[i : i+1])
			if count == maxCount || size+cost > maxBytes {
				break fill
			}
			keep[i] = true
			count++
			size += cost
		}
	}
	omitted = map[string]int{}
	for i := range diagnostics {
		if keep[i] {
			kept = append(kept, diagnostics[i])
		} else {
			omitted[diagnostics[i].Kind]++
		}
	}
	return slices.Clip(kept), omitted
}
