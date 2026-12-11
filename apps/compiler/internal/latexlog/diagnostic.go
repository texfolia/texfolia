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

// Severity is how bad a diagnostic is.
type Severity uint8

const (
	Error Severity = iota
	Warning
	Info
)

func (s Severity) String() string { return [...]string{"error", "warning", "info"}[s] }

// Kind is what a diagnostic is about.
type Kind uint8

const (
	KindError Kind = iota
	KindWarning
	BadBox
	MissingFile
	MissingPackage
	MissingFont
	MissingCharacter
	UndefinedReference
	UndefinedCitation
)

var kindNames = [...]string{
	"error", "warning", "bad-box", "missing-file", "missing-package", "missing-font",
	"missing-character", "undefined-reference", "undefined-citation",
}

func (k Kind) String() string { return kindNames[k] }

// Source is the program whose message it is.
type Source uint8

const (
	TeX Source = iota
	BibTeX
	Biber
)

func (s Source) String() string { return [...]string{"tex", "bibtex", "biber"}[s] }

// Diagnostic is one message from the log. Its JSON is the wire format of the
// compiler's result and of the web compile protocol.
type Diagnostic struct {
	// Message is on one line, with continuation lines joined.
	Message string
	// Path is the file the message is about: the project's name for it, or
	// the path as the log prints it when there's no resolver. Empty when the
	// resolver rejects the file, or the log doesn't say.
	Path string
	// Package is the package or class that reported the message.
	Package string
	// Missing is, for missing files, packages and fonts, the name TeX looked for.
	Missing string
	// Context is, for TeX errors, the source text up to where TeX stopped reading.
	Context string
	// Line is the 1-based line in Path, and EndLine the last of a range, such
	// as a bad box's paragraph; 0 when the log doesn't say.
	Line, EndLine int32
	Severity      Severity
	Kind          Kind
	Source        Source
	// Hint is a plain-language explanation of a common message.
	Hint Hint
}

const hex = "0123456789abcdef"

// plain are the bytes a JSON string holds as they are: all but quotes,
// backslashes and control characters. Bytes of UTF-8 are plain in valid UTF-8.
var plain = func() (plain [256]bool) {
	for c := 0x20; c < 256; c++ {
		plain[c] = c != '"' && c != '\\'
	}
	return plain
}()

// appendString appends s as a JSON string. Invalid UTF-8 becomes U+FFFD.
func appendString(out []byte, s string) []byte {
	out = append(out, '"')
	valid := utf8.ValidString(s)
	start := 0
	for i := 0; i < len(s); {
		c := s[i]
		if plain[c] && (valid || c < utf8.RuneSelf) {
			i++
			continue
		}
		if c >= utf8.RuneSelf {
			r, size := utf8.DecodeRuneInString(s[i:])
			if r != utf8.RuneError || size != 1 {
				i += size
				continue
			}
		}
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
			if c >= utf8.RuneSelf {
				out = append(out, "�"...)
			} else {
				out = append(out, '\\', 'u', '0', '0', hex[c>>4], hex[c&0xf])
			}
		}
		i++
		start = i
	}
	out = append(out, s[start:]...)
	return append(out, '"')
}

// appendField and appendNumber append a field, unless it's empty.
func appendField(out []byte, name, value string) []byte {
	if value == "" {
		return out
	}
	return appendString(append(out, name...), value)
}

func appendNumber(out []byte, name string, value int32) []byte {
	if value == 0 {
		return out
	}
	return strconv.AppendInt(append(out, name...), int64(value), 10)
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
		out = append(out, `{"severity":"`...)
		out = append(out, d.Severity.String()...)
		out = append(out, `","kind":"`...)
		out = append(out, d.Kind.String()...)
		out = append(out, `","source":"`...)
		out = append(out, d.Source.String()...)
		out = append(out, `","message":`...)
		out = appendString(out, d.Message)
		out = appendField(out, `,"path":`, d.Path)
		out = appendNumber(out, `,"line":`, d.Line)
		out = appendNumber(out, `,"endLine":`, d.EndLine)
		out = appendField(out, `,"package":`, d.Package)
		out = appendField(out, `,"missing":`, d.Missing)
		out = appendField(out, `,"context":`, d.Context)
		out = appendField(out, `,"hint":`, d.Hint.String())
		out = append(out, '}')
	}
	return append(out, ']')
}

// encodedSize is about what AppendJSON appends, so it grows its buffer once.
func encodedSize(diagnostics []Diagnostic) int {
	size := 2
	for i := range diagnostics {
		d := &diagnostics[i]
		size += 130 + len(d.Message) + len(d.Path) + len(d.Package) + len(d.Missing) + len(d.Context) +
			len(d.Hint.String())
	}
	return size
}

// Shorten cuts the long fields of diagnostics to max bytes, with an ellipsis.
// A message TeX wraps at 10,000 columns can be hundreds of KiB with its
// continuation lines; real ones are a line or two.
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
	for severity := Error; severity <= Info; severity++ {
		for i := range diagnostics {
			if diagnostics[i].Severity != severity {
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
			omitted[diagnostics[i].Kind.String()]++
		}
	}
	return slices.Clip(kept), omitted
}
