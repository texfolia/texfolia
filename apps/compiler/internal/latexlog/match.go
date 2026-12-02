package latexlog

import "strings"

// Hand-written matchers for the shapes of TeX, BibTeX and Biber lines. They
// stand in for regular expressions, which are an order of magnitude slower
// than these on a log's thousands of lines. Each says what it matches.

// fileLine is a file-line-error message: `[error: |warning: ]<file>:<line>:
// [<column>:] <message>`.
type fileLine struct {
	severity string
	file     string
	line     string // digits
	message  string
}

// matchFileLine reads a message in -file-line-error format. The file is a
// quoted name, a name without colons, or one with a drive letter.
func matchFileLine(line string) (fileLine, bool) {
	// The line number sits between colons, so a line without one is none.
	colon := strings.IndexByte(line, ':')
	if colon < 0 {
		return fileLine{}, false
	}
	for _, prefix := range [...]string{"error:", "warning:"} {
		if strings.HasPrefix(line, prefix) {
			rest := line[len(prefix):]
			if m, ok := matchFileLineBody(rest[spaceEnd(rest):]); ok {
				m.severity = prefix[:len(prefix)-1]
				return m, true
			}
		}
	}
	return matchFileLineBody(line)
}

func matchFileLineBody(s string) (fileLine, bool) {
	if s == "" {
		return fileLine{}, false
	}
	// "name"
	if s[0] == '"' {
		if end := strings.IndexByte(s[1:], '"'); end > 0 {
			if m, ok := matchLocation(s[:end+2], s[end+2:]); ok {
				return m, true
			}
		}
	}
	// name, up to the first colon.
	first := strings.IndexByte(s, ':')
	if first < 1 {
		return fileLine{}, false
	}
	if strings.IndexByte(s[:first], '"') < 0 {
		if m, ok := matchLocation(s[:first], s[first:]); ok {
			return m, true
		}
	}
	// C:name, with the drive's colon.
	if isLetter(s[0]) && first == 1 {
		if next := strings.IndexByte(s[2:], ':'); next > 0 {
			name := s[:2+next]
			if strings.IndexByte(name, '"') < 0 {
				return matchLocation(name, s[2+next:])
			}
		}
	}
	return fileLine{}, false
}

// matchLocation reads `:<line>:[<column>:]\s+<message>` after a file name.
func matchLocation(file, rest string) (fileLine, bool) {
	if rest == "" || rest[0] != ':' {
		return fileLine{}, false
	}
	rest = rest[1:]
	end := digitsEnd(rest)
	if end == 0 || end >= len(rest) || rest[end] != ':' {
		return fileLine{}, false
	}
	number := rest[:end]
	rest = rest[end+1:]
	if column := digitsEnd(rest); column > 0 && column < len(rest) && rest[column] == ':' {
		rest = rest[column+1:]
	}
	space := spaceEnd(rest)
	if space == 0 {
		return fileLine{}, false
	}
	message := rest[space:]
	if hasTerminator(message) {
		return fileLine{}, false
	}
	return fileLine{file: file, line: number, message: message}, true
}

// matchTexError is /^! (.*)$/: the message after "! ".
func matchTexError(line string) (string, bool) {
	if !strings.HasPrefix(line, "! ") || hasTerminator(line[2:]) {
		return "", false
	}
	return line[2:], true
}

// matchContext is /^l\.(\d+)(?:\s(.*))?$/: the line TeX stopped on, and its
// source text up to where it stopped.
func matchContext(line string) (digits, text string, ok bool) {
	if len(line) < 3 || line[0] != 'l' || line[1] != '.' {
		return
	}
	end := 2 + digitsEnd(line[2:])
	if end == 2 {
		return
	}
	if end == len(line) {
		return line[2:end], "", true
	}
	spaced, size := spaceAt(line, end)
	if !spaced || hasTerminator(line[end+size:]) {
		return
	}
	return line[2:end], line[end+size:], true
}

var warningNames = [...]string{
	"LaTeX", "LaTeX Font", "LaTeX3", "LaTeX NFSS", "Package ", "Class ", "Module ",
	"pdfTeX", "XeTeX", "LuaTeX", "luaotfload",
}

// matchWarning is the start of a warning:
//
//	/^(LaTeX|LaTeX Font|LaTeX3|LaTeX NFSS|Package (\S+)|Class (\S+)|Module (\S+)|pdfTeX|XeTeX|LuaTeX|luaotfload) [Ww]arning(?: \([^)]*\))?:\s*(.*)$/
//
// It returns who reported it, as the line names it, and for packages, classes
// and modules their name.
func matchWarning(line string) (header, owner string, ok bool) {
	if len(line) < 13 {
		return
	}
	switch line[0] {
	case 'L', 'P', 'C', 'M', 'p', 'X', 'l':
	default:
		return
	}
	if !strings.Contains(line, "arning") {
		return
	}
	for _, name := range warningNames {
		if !strings.HasPrefix(line, name) {
			continue
		}
		rest := line[len(name):]
		named := name[len(name)-1] == ' '
		who := ""
		if named {
			n := nonSpaceEnd(rest)
			if n == 0 {
				continue
			}
			who, rest = rest[:n], rest[n:]
		}
		if !warningTail(rest) {
			continue
		}
		if named {
			return name + who, who, true
		}
		return name, "", true
	}
	return
}

// warningTail is / [Ww]arning(?: \([^)]*\))?:\s*(.*)$/ at the start of s.
func warningTail(s string) bool {
	if len(s) < 9 || s[0] != ' ' || (s[1] != 'W' && s[1] != 'w') || s[2:8] != "arning" {
		return false
	}
	s = s[8:]
	switch {
	case s[0] == ':':
		s = s[1:]
	case strings.HasPrefix(s, " ("):
		close := strings.IndexByte(s[2:], ')')
		if close < 0 || 3+close >= len(s) || s[3+close] != ':' {
			return false
		}
		s = s[4+close:]
	default:
		return false
	}
	return !hasTerminator(s[spaceEnd(s):])
}

type badBox struct {
	over bool
	end  int // the end of the match
	// The lines the box starts and ends at, as digits, when the line has them.
	start, last string
}

// matchBadBox is
//
//	/^(Over|Under)full \\[hv]box \([^)]*\)(?: in paragraph at lines (\d+)--(\d+)| in alignment at lines (\d+)--(\d+)| detected at line (\d+)| has occurred while \\output is active)?/
func matchBadBox(line string) (m badBox, ok bool) {
	i := 0
	switch {
	case strings.HasPrefix(line, "Overfull \\"):
		m.over, i = true, 10
	case strings.HasPrefix(line, "Underfull \\"):
		i = 11
	default:
		return m, false
	}
	if i+6 > len(line) || (line[i] != 'h' && line[i] != 'v') || line[i+1:i+6] != "box (" {
		return m, false
	}
	close := strings.IndexByte(line[i+6:], ')')
	if close < 0 {
		return m, false
	}
	m.end = i + 7 + close
	rest := line[m.end:]
	// pair reads `<n>--<m>` and single reads `<n>`, at s, the tail of rest.
	pair := func(s string) bool {
		a := digitsEnd(s)
		if a == 0 || !strings.HasPrefix(s[a:], "--") {
			return false
		}
		b := a + 2 + digitsEnd(s[a+2:])
		if b == a+2 {
			return false
		}
		m.start, m.last = s[:a], s[a+2:b]
		m.end += len(rest) - len(s) + b
		return true
	}
	single := func(s string) bool {
		a := digitsEnd(s)
		if a == 0 {
			return false
		}
		m.start = s[:a]
		m.end += len(rest) - len(s) + a
		return true
	}
	switch {
	case strings.HasPrefix(rest, " in paragraph at lines ") && pair(rest[23:]):
	case strings.HasPrefix(rest, " in alignment at lines ") && pair(rest[23:]):
	case strings.HasPrefix(rest, " detected at line ") && single(rest[18:]):
	case strings.HasPrefix(rest, ` has occurred while \output is active`):
		m.end += 37
	}
	return m, true
}

// matchNoFile is /^No file (.+)\.$/: the name TeX didn't find.
func matchNoFile(line string) (string, bool) {
	if !strings.HasPrefix(line, "No file ") || len(line) < 10 || line[len(line)-1] != '.' {
		return "", false
	}
	name := line[8 : len(line)-1]
	if hasTerminator(name) {
		return "", false
	}
	return name, true
}

// optionalExtension reports whether a missing file has an extension of
// auxiliary files TeX reads only when they exist, whose absence is normal:
// /\.(?:aux|toc|lof|lot|bbl|out|nav|snm|vrb|ind|gls|glo|acr|nls|brf|loa|lol|thm|xdy|run\.xml|bcf)$/i.
func optionalExtension(name string) bool {
	dot := strings.LastIndexByte(name, '.')
	if dot < 0 {
		return false
	}
	switch strings.ToLower(name[dot+1:]) {
	case "aux", "toc", "lof", "lot", "bbl", "out", "nav", "snm", "vrb", "ind", "gls",
		"glo", "acr", "nls", "brf", "loa", "lol", "thm", "xdy", "bcf":
		return true
	case "xml":
		return dot >= 4 && strings.EqualFold(name[dot-3:dot], "run") && name[dot-4] == '.'
	}
	return false
}

// bibtexError is /^(.*?)---(?:line (\d+) of file|while reading file) (.+)$/.
type bibtexError struct {
	message string
	line    string // digits; empty after "while reading file"
	file    string
}

func matchBibtexError(line string) (m bibtexError, ok bool) {
	for from := 0; ; {
		i := strings.Index(line[from:], "---")
		if i < 0 {
			return m, false
		}
		i += from
		rest := line[i+3:]
		var digits string
		switch {
		case strings.HasPrefix(rest, "line "):
			end := digitsEnd(rest[5:])
			if end > 0 && strings.HasPrefix(rest[5+end:], " of file ") {
				digits, rest = rest[5:5+end], rest[5+end+9:]
			} else {
				rest = ""
			}
		case strings.HasPrefix(rest, "while reading file "):
			rest = rest[len("while reading file "):]
		default:
			rest = ""
		}
		if rest != "" && !hasTerminator(line) {
			return bibtexError{message: line[:i], line: digits, file: rest}, true
		}
		from = i + 1
	}
}

// matchBibtexLocation is /^--line (\d+) of file (.+)$/.
func matchBibtexLocation(line string) (digits, file string, ok bool) {
	if !strings.HasPrefix(line, "--line ") {
		return
	}
	rest := line[7:]
	end := digitsEnd(rest)
	if end == 0 || !strings.HasPrefix(rest[end:], " of file ") {
		return
	}
	file = rest[end+9:]
	if file == "" || hasTerminator(file) {
		return
	}
	return rest[:end], file, true
}

// isBibtexFatal is
//
//	/^(?:I couldn't open (?:database |style |auxiliary )?file|I found no \\(?:bibdata|bibstyle|citation)|Illegal, another \\bib(?:data|style) command)/.
func isBibtexFatal(line string) bool {
	switch {
	case strings.HasPrefix(line, "I couldn't open "):
		rest := line[16:]
		if strings.HasPrefix(rest, "file") {
			return true
		}
		for _, kind := range [...]string{"database ", "style ", "auxiliary "} {
			if strings.HasPrefix(rest, kind) {
				return strings.HasPrefix(rest[len(kind):], "file")
			}
		}
		return false
	case strings.HasPrefix(line, `I found no \`):
		rest := line[len(`I found no \`):]
		return strings.HasPrefix(rest, "bibdata") || strings.HasPrefix(rest, "bibstyle") ||
			strings.HasPrefix(rest, "citation")
	case strings.HasPrefix(line, `Illegal, another \bib`):
		rest := line[len(`Illegal, another \bib`):]
		return strings.HasPrefix(rest, "data command") || strings.HasPrefix(rest, "style command")
	}
	return false
}

// biberPrefix skips what may come before a Biber message: latexmk's "Biber
// error: " and Biber's own `[<n>] <where>> `.
func biberPrefix(line string) string {
	for _, lead := range [...]string{"Biber error: ", "Biber warning: "} {
		line = strings.TrimPrefix(line, lead)
	}
	if len(line) > 3 && line[0] == '[' {
		end := digitsEnd(line[1:])
		if end > 0 && strings.HasPrefix(line[1+end:], "] ") {
			if gt := strings.IndexByte(line[3+end:], '>'); gt >= 0 && strings.HasPrefix(line[3+end+gt:], "> ") {
				return line[3+end+gt+2:]
			}
		}
	}
	return line
}

// matchBiber is /^(?:\[\d+\] [^>]*> )?(WARN|ERROR) - (.*)$/ after latexmk's
// prefix: the severity and the message.
func matchBiber(line string) (severity, message string, ok bool) {
	if line == "" {
		return
	}
	switch line[0] {
	case 'W', 'E', '[', 'B':
	default:
		return
	}
	rest := biberPrefix(line)
	switch {
	case strings.HasPrefix(rest, "WARN - "):
		severity, message = "warning", rest[7:]
	case strings.HasPrefix(rest, "ERROR - "):
		severity, message = "error", rest[8:]
	default:
		return "", "", false
	}
	if hasTerminator(message) {
		return "", "", false
	}
	return severity, message, true
}

// matchBiberSource is
// /^(?:\[\d+\] [^>]*> )?INFO - (?:Found BibTeX data source|Looking for bibtex file) '([^']+)'/:
// the file Biber is reading.
func matchBiberSource(line string) (string, bool) {
	if line == "" || (line[0] != 'I' && line[0] != '[' && line[0] != 'B') {
		return "", false
	}
	rest := biberPrefix(line)
	if !strings.HasPrefix(rest, "INFO - ") {
		return "", false
	}
	rest = rest[7:]
	for _, lead := range [...]string{"Found BibTeX data source '", "Looking for bibtex file '"} {
		if strings.HasPrefix(rest, lead) {
			rest = rest[len(lead):]
			end := strings.IndexByte(rest, '\'')
			if end > 0 {
				return rest[:end], true
			}
		}
	}
	return "", false
}

// looksLikePath reports whether text after "(" or before ":<line>:" names a
// file: a path with a directory, or a name with an extension.
func looksLikePath(text string) bool {
	if text == "" {
		return false
	}
	if strings.HasPrefix(text, "./") || strings.HasPrefix(text, "../") || text[0] == '/' ||
		strings.HasPrefix(text, "~/") ||
		(len(text) >= 3 && isLetter(text[0]) && text[1] == ':' && (text[2] == '/' || text[2] == '\\')) {
		return true
	}
	if isDigit(text[0]) || hasSpace(text) {
		return false
	}
	// /\.[A-Za-z][\w-]*$/ can only match at the last ".".
	dot := strings.LastIndexByte(text, '.')
	if dot < 0 || dot+1 >= len(text) || !isLetter(text[dot+1]) {
		return false
	}
	for i := dot + 2; i < len(text); i++ {
		if c := text[i]; !isWordByte(c) && c != '-' {
			return false
		}
	}
	return true
}

// isIndentedContext is /^\s*l\.\d/.
func isIndentedContext(line string) bool {
	i := spaceEnd(line)
	return i+2 < len(line) && line[i] == 'l' && line[i+1] == '.' && isDigit(line[i+2])
}

// isIndented is /^ {4,}\S/: continuation lines of LaTeX's own messages.
func isIndented(line string) bool {
	if !strings.HasPrefix(line, "    ") {
		return false
	}
	i := 4
	for i < len(line) && line[i] == ' ' {
		i++
	}
	if i == len(line) {
		return false
	}
	ok, _ := spaceAt(line, i)
	return !ok
}

// isRunaway is /^Runaway (?:argument|definition|preamble|text)\?/.
func isRunaway(line string) bool {
	if !strings.HasPrefix(line, "Runaway ") {
		return false
	}
	rest := line[8:]
	for _, what := range [...]string{"argument?", "definition?", "preamble?", "text?"} {
		if strings.HasPrefix(rest, what) {
			return true
		}
	}
	return false
}

// isLatexmkLine is /^(?:Latexmk|Rule '|Collected error summary)/: latexmk's
// own messages, which aren't part of the transcript.
func isLatexmkLine(line string) bool {
	return strings.HasPrefix(line, "Latexmk") || strings.HasPrefix(line, "Rule '") ||
		strings.HasPrefix(line, "Collected error summary")
}

// isBibtexSkipped is
// /^(?: : |\(Error may have been on previous line\)|I'm skipping whatever remains)/:
// BibTeX's quote of an entry and its notes about it.
func isBibtexSkipped(line string) bool {
	return strings.HasPrefix(line, " : ") || strings.HasPrefix(line, "(Error may have been on previous line)") ||
		strings.HasPrefix(line, "I'm skipping whatever remains")
}

// isTexContext is /^(?:<[^>]*>|\\\S|\s*$)/: the lines TeX prints for the
// context of an error: "<argument> ...", macro expansions and blank lines.
func isTexContext(line string) bool {
	if line == "" {
		return true
	}
	switch line[0] {
	case '<':
		return strings.IndexByte(line, '>') > 0
	case '\\':
		if len(line) == 1 {
			return false
		}
		ok, _ := spaceAt(line, 1)
		return !ok
	}
	return spaceEnd(line) == len(line)
}
