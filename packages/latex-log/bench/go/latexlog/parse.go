// Package latexlog is a Go port of @texfolia/latex-log's parser, for the
// NAT-514 benchmark. It follows src/parse.ts line by line, so both produce
// the same diagnostics; bench/run.ts checks that on every fixture.
package latexlog

import (
	"encoding/json"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Diagnostic is LatexLogDiagnostic. Absent fields are left out of its JSON.
type Diagnostic struct {
	Severity string `json:"severity"`
	Kind     string `json:"kind"`
	Source   string `json:"source"`
	Message  string `json:"message"`
	Path     string `json:"path,omitempty"`
	Line     int    `json:"line,omitempty"`
	EndLine  *int   `json:"endLine,omitempty"`
	Package  string `json:"package,omitempty"`
	Missing  string `json:"missing,omitempty"`
	Context  string `json:"context,omitempty"`
	Hint     string `json:"hint,omitempty"`
}

// Options is ParseLatexLogOptions.
type Options struct {
	// ResolvePath maps a path as the log prints it to the caller's name for
	// it; false for files the caller doesn't know.
	ResolvePath func(string) (string, bool)
	MainFile    string
	// LineWidth is TeX's max_print_line: 0 detects it, -1 turns unwrapping off.
	LineWidth int
	Hints     bool
}

const defaultLineWidth = 79

// noLine marks a line number the log doesn't give.
const noLine = -1

var (
	startsEntry      = js(`^(?:l\.\d+ |! |(?:LaTeX|Package \S+|Class \S+) (?:Warning|Error|Info):|(?:Over|Under)full \\[hv]box )`)
	unwrappedLine    = js(`^(?:This is |Latexmk|Rule ')`)
	pathStart        = js(`^(?:\.{1,2}/|/|~/|[A-Za-z]:[\\/])`)
	hasSpace         = js(`\s`)
	extension        = js(`\.[A-Za-z][\w-]*$`)
	startsWithDigit  = js(`^\d`)
	unquoteQuotes    = js(`^"(.*)"$`)
	unquoteDotSlash  = js(`^(?:\./)+`)
	optionalFiles    = js(`(?i)\.(?:aux|toc|lof|lot|bbl|out|nav|snm|vrb|ind|gls|glo|acr|nls|brf|loa|lol|thm|xdy|run\.xml|bcf)$`)
	fileLineError    = guard(js(`^(?:(error|warning):\s*)?("[^"]+"|[^:"]+?|[A-Za-z]:[^:"]+?):(\d+):(?:\d+:)?\s+(.*)$`), hasColonDigit)
	texError         = guard(js(`^! (.*)$`), prefix("! "))
	contextLine      = guard(js(`^l\.(\d+)(?:\s(.*))?$`), prefix("l."))
	warningHeader    = guard(js(`^(LaTeX|LaTeX Font|LaTeX3|LaTeX NFSS|Package (\S+)|Class (\S+)|Module (\S+)|pdfTeX|XeTeX|LuaTeX|luaotfload) (?:[Ww]arning)(?: \([^)]*\))?:\s*(.*)$`), contains("arning"))
	badBox           = guard(js(`^(Over|Under)full \\[hv]box \([^)]*\)(?: in paragraph at lines (\d+)--(\d+)| in alignment at lines (\d+)--(\d+)| detected at line (\d+)| has occurred while \\output is active)?`), contains("full \\"))
	missingCharacter = guard(js(`^Missing character: (.*)$`), prefix("Missing character: "))
	noFile           = guard(js(`^No file (.+)\.$`), prefix("No file "))
	bibtexError      = guard(js(`^(.*?)---(?:line (\d+) of file|while reading file) (.+)$`), contains("---"))
	bibtexWarning    = guard(js(`^Warning--(.*)$`), prefix("Warning--"))
	bibtexLocation   = guard(js(`^--line (\d+) of file (.+)$`), prefix("--line "))
	bibtexFatal      = guard(js(`^(?:I couldn't open (?:database |style |auxiliary )?file|I found no \\(?:bibdata|bibstyle|citation)|Illegal, another \\bib(?:data|style) command)`), anyPrefix("I ", "Illegal"))
	biberMessage     = guard(js(`^(?:\[\d+\] [^>]*> )?(WARN|ERROR) - (.*)$`), contains(" - "))
	biberSource      = guard(js(`^(?:\[\d+\] [^>]*> )?INFO - (?:Found BibTeX data source|Looking for bibtex file) '([^']+)'`), contains("INFO - "))
	biberSubsystem   = js(`BibTeX subsystem: (.+?), line (\d+), `)
	biberTempCopy    = js(`([^/]+\.bib)_\d+\.utf8$`)
	biberFile        = js(`(?:in file|Entry '[^']*' \() ?'?([^'()]+\.bib)'?`)
	packageError     = js(`^(?:Fatal )?(?:Package|Class|Module) (\S+) Error:`)
	indented         = guard(js(`^ {4,}\S`), prefix("    "))
	indentedContext  = js(`^\s*l\.\d`)
	onlySpaces       = js(`^ *$`)
	controlM         = js(`\^\^M$`)
	emergencyStop    = guard(js(`^Emergency stop\.?$`), prefix("Emergency stop"))
	texContext       = js(`^(?:<[^>]*>|\\\S|\s*$)`)
	runaway          = guard(js(`^Runaway (?:argument|definition|preamble|text)\?`), prefix("Runaway "))
	bibtexSkipped    = js(`^(?: : |\(Error may have been on previous line\)|I'm skipping whatever remains)`)
	latexmkLine      = guard(js(`^(?:Latexmk|Rule '|Collected error summary)`), anyPrefix("Latexmk", "Rule '", "Collected error summary"))

	classifyFile = []guarded{
		guard(js("File [`'\"]([^'\"]+)' not found"), contains("' not found")),
		guard(js("I can't find file [`'\"]([^'\"]+)'"), contains("I can't find file ")),
		guard(js(`^No file (.+)\.$`), prefix("No file ")),
		guard(js(`I couldn't open (?:database |style |auxiliary )?file (\S+)`), contains("I couldn't open ")),
	}
	packageOrClass  = js(`\.(?:sty|cls)$`)
	fontNotFound    = guard(js(`The font "([^"]+)" cannot be found`), contains("cannot be found"))
	fontNotLoadable = guard(js(`Font \\?[^=\s]+=(?:name:|file:)?([^:;\s]+).*? not loadable`), contains(" not loadable"))
	undefinedCite   = guard(js("Citation [`'\"].*' (?:on page \\S+ )?undefined|didn't find a database entry|There were undefined citations"), func(s string) bool {
		return strings.Contains(s, "undefined") && strings.Contains(s, "Citation ") ||
			strings.Contains(s, "didn't find a database entry") || strings.Contains(s, "There were undefined citations")
	})
	undefinedRef = guard(js("Reference [`'\"].*' (?:on page \\S+ )?undefined|There were undefined references"), func(s string) bool {
		return strings.Contains(s, "undefined") && (strings.Contains(s, "Reference ") || strings.Contains(s, "There were undefined references"))
	})
)

// columns counts a line's columns as UTF-16 code units (JavaScript's length),
// bytes (pdfTeX) and characters (XeTeX).
func columns(line string) (utf16, bytes, chars int) {
	for _, r := range line {
		chars++
		utf16++
		if r > 0xffff {
			utf16++
		}
	}
	return utf16, len(line), chars
}

func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		n++
		if r > 0xffff {
			n++
		}
	}
	return n
}

// utf16Offset is the byte offset of UTF-16 offset n in s, like slice(0, n).
func utf16Offset(s string, n int) int {
	units := 0
	for i, r := range s {
		if units >= n {
			return i
		}
		units++
		if r > 0xffff {
			units++
		}
	}
	return len(s)
}

func unwrap(lines []string, width int) []string {
	full := func(line string, index int) bool {
		if index+1 >= len(lines) {
			return false
		}
		u, b, c := columns(line)
		if float64(u) < float64(width)/4 {
			return false
		}
		fills := func(n int) bool { return n == width || n == width+1 }
		return (fills(u) || fills(b) || fills(c)) &&
			!strings.HasSuffix(line, "...") && !startsEntry.MatchString(lines[index+1])
	}
	result := make([]string, 0, len(lines))
	var buffer strings.Builder
	buffering := false
	for index, line := range lines {
		if !full(line, index) {
			if buffering {
				buffer.WriteString(line)
				result = append(result, buffer.String())
				buffer.Reset()
				buffering = false
			} else {
				result = append(result, line)
			}
			continue
		}
		buffer.WriteString(line)
		buffering = true
	}
	if buffering {
		result = append(result, buffer.String())
	}
	return result
}

func looksLikePath(text string) bool {
	if text == "" {
		return false
	}
	if pathStart.MatchString(text) {
		return true
	}
	return !hasSpace.MatchString(text) && extension.MatchString(text) && !startsWithDigit.MatchString(text)
}

func unquote(path string) string {
	path = unquoteQuotes.ReplaceAllString(path, "$1")
	return unquoteDotSlash.ReplaceAllString(path, "")
}

// number parses TeX's digits; noLine when out of JavaScript's safe range.
func number(digits string) int {
	n, err := strconv.ParseInt(digits, 10, 64)
	if err != nil || n > 1<<53-1 {
		return noLine
	}
	return int(n)
}

func isDigit(c byte) bool { return c >= '0' && c <= '9' }

// digits returns the end of the run of digits at start.
func digits(text string, start int) int {
	for start < len(text) && isDigit(text[start]) {
		start++
	}
	return start
}

// lineFromText matches /(?:on input line|on line|at lines?|line) (\d+)(?:--(\d+))?/
// by hand: the first "line <n>" or "at lines <n>", with an optional "--<m>".
// The alternatives all end at the same "line", so the leftmost match is
// the one at the first "line" that is followed by a number.
func lineFromText(text string) (line int, end *int) {
	for from := 0; ; {
		i := strings.Index(text[from:], "line")
		if i < 0 {
			return noLine, nil
		}
		i += from
		j := i + 4
		if j < len(text) && text[j] == 's' && i >= 3 && text[i-3:i] == "at " {
			j++
		}
		if j+1 < len(text) && text[j] == ' ' && isDigit(text[j+1]) {
			e := digits(text, j+1)
			if strings.HasPrefix(text[e:], "--") && e+2 < len(text) && isDigit(text[e+2]) {
				n := number(text[e+2 : digits(text, e+2)])
				end = &n
			}
			return number(text[j+1 : e]), end
		}
		from = i + 1
	}
}

func classify(message, fallback string) (kind, missing string) {
	for _, pattern := range classifyFile {
		if m := pattern.FindStringSubmatch(message); m != nil {
			if m[1] != "" {
				if packageOrClass.MatchString(m[1]) {
					return "missing-package", m[1]
				}
				return "missing-file", m[1]
			}
			break
		}
	}
	if m := fontNotFound.FindStringSubmatch(message); m != nil {
		return "missing-font", m[1]
	}
	if m := fontNotLoadable.FindStringSubmatch(message); m != nil {
		return "missing-font", m[1]
	}
	if strings.HasPrefix(message, "Missing character:") {
		return "missing-character", ""
	}
	if undefinedCite.MatchString(message) {
		return "undefined-citation", ""
	}
	if undefinedRef.MatchString(message) {
		return "undefined-reference", ""
	}
	return fallback, ""
}

// tidy collapses runs of whitespace to one space and trims the ends, as
// message.replace(/\s+/g, " ").trim() does.
func tidy(message string) string {
	var out strings.Builder
	out.Grow(len(message))
	space := false
	for _, r := range message {
		if isJSSpace(r) {
			space = true
			continue
		}
		if space && out.Len() > 0 {
			out.WriteByte(' ')
		}
		space = false
		out.WriteRune(r)
	}
	return out.String()
}

type stackEntry struct {
	name string
	file bool
}

type resolution struct {
	path string
	ok   bool
}

type dedupeKey struct {
	path     string
	line     int
	severity string
	message  string
}

type parser struct {
	lines    []string
	options  Options
	stack    []stackEntry
	resolved map[string]resolution
	results  []Diagnostic
	index    map[dedupeKey]int
}

type errorStartInfo struct {
	message  string
	file     string
	hasFile  bool
	line     int
	severity string
}

func (p *parser) resolve(raw string) (string, bool) {
	path := unquote(raw)
	if p.options.ResolvePath != nil {
		return p.options.ResolvePath(path)
	}
	return path, true
}

func (p *parser) currentPath() string {
	for i := len(p.stack) - 1; i >= 0; i-- {
		entry := p.stack[i]
		if !entry.file {
			continue
		}
		r, ok := p.resolved[entry.name]
		if !ok {
			path, found := p.resolve(entry.name)
			r = resolution{path, found}
			p.resolved[entry.name] = r
		}
		if !r.ok {
			return ""
		}
		return r.path
	}
	return p.options.MainFile
}

// track follows the files TeX opens and closes on a line, as the regular
// expression /\((?:("[^"]*")|([^()\s"]*))|\)/g does.
func (p *parser) track(line string) {
	for i := 0; i < len(line); {
		switch line[i] {
		case ')':
			if len(p.stack) > 0 {
				p.stack = p.stack[:len(p.stack)-1]
			}
			i++
		case '(':
			var name string
			if i+1 < len(line) && line[i+1] == '"' {
				if end := strings.IndexByte(line[i+2:], '"'); end >= 0 {
					name = line[i+1 : i+3+end]
					i += 3 + end
					p.stack = append(p.stack, stackEntry{name, looksLikePath(name)})
					continue
				}
			}
			j := i + 1
			for j < len(line) {
				c := line[j]
				if c == '(' || c == ')' || c == '"' {
					break
				}
				if c < utf8.RuneSelf {
					if isJSSpace(rune(c)) {
						break
					}
					j++
					continue
				}
				r, size := utf8.DecodeRuneInString(line[j:])
				if isJSSpace(r) {
					break
				}
				j += size
			}
			name = line[i+1 : j]
			p.stack = append(p.stack, stackEntry{name, looksLikePath(name)})
			i = j
		default:
			i++
		}
	}
}

func (p *parser) add(d Diagnostic) {
	if d.Line < 1 {
		d.Line = 0
	}
	if p.options.Hints {
		d.Hint = HintFor(d.Message)
	}
	key := dedupeKey{d.Path, d.Line, d.Severity, strings.TrimSuffix(d.Message, ".")}
	if existing, ok := p.index[key]; ok {
		if p.results[existing].Context == "" && d.Context != "" {
			p.results[existing].Context = d.Context
		}
		return
	}
	p.index[key] = len(p.results)
	p.results = append(p.results, d)
}

func (p *parser) continuation(start int, name string) (string, int) {
	var parts []string
	index := start
	prefix := "(" + name + ")"
	for ; index < len(p.lines) && len(parts) < 20; index++ {
		line := p.lines[index]
		if name != "" && strings.HasPrefix(line, prefix) {
			rest := line[len(prefix):]
			if trimmed := jsTrimStart(rest); len(trimmed) < len(rest) {
				parts = append(parts, trimmed)
				continue
			}
		}
		if indented.MatchString(line) && !indentedContext.MatchString(line) {
			parts = append(parts, line)
			continue
		}
		break
	}
	return strings.Join(parts, " "), index
}

func (p *parser) errorStart(line string) (errorStartInfo, bool) {
	if m := fileLineError.FindStringSubmatchIndex(line); m != nil {
		file, _ := group(line, m, 2)
		if looksLikePath(file) {
			kind, _ := group(line, m, 1)
			digits, _ := group(line, m, 3)
			message, _ := group(line, m, 4)
			severity := "error"
			if kind == "warning" {
				severity = "warning"
			}
			return errorStartInfo{message, file, true, number(digits), severity}, true
		}
	}
	if m := texError.FindStringSubmatch(line); m != nil {
		return errorStartInfo{message: jsTrim(m[1]), line: noLine, severity: "error"}, true
	}
	return errorStartInfo{}, false
}

func (p *parser) errorContext(start int) (line int, context string, end int) {
	index := start
	for ; index < len(p.lines) && index < start+40; index++ {
		text := p.lines[index]
		if m := contextLine.FindStringSubmatchIndex(text); m != nil {
			digits, _ := group(text, m, 1)
			before, _ := group(text, m, 2)
			next := ""
			if index+1 < len(p.lines) {
				next = p.lines[index+1]
			}
			width := utf16Len(text)
			cut := utf16Offset(next, width)
			var after string
			if onlySpaces.MatchString(next[:cut]) {
				after = next[cut:]
			} else {
				after = jsTrimStart(next)
			}
			context = jsTrim(controlM.ReplaceAllString(before+after, ""))
			return number(digits), context, index + 2
		}
		stop, isError := p.errorStart(text)
		if isError || warningHeader.MatchString(text) {
			if isError && emergencyStop.MatchString(stop.message) {
				stopLine := stop.line
				if stopLine <= 0 {
					stopLine, _, _ = p.errorContext(index + 1)
				}
				return stopLine, "", index
			}
			return noLine, "", index
		}
	}
	return noLine, "", p.skipTexContext(start)
}

func (p *parser) skipTexContext(start int) int {
	index := start
	for index < len(p.lines) && texContext.MatchString(p.lines[index]) {
		index++
	}
	return index
}

func (p *parser) texErrorAt(index int, start errorStartInfo) int {
	packageName := ""
	if m := packageError.FindStringSubmatch(start.message); m != nil {
		packageName = m[1]
	}
	owner := packageName
	if owner == "" {
		owner = "LaTeX"
	}
	more, moreEnd := p.continuation(index+1, owner)
	contextLineNumber, context, contextEnd := p.errorContext(moreEnd)
	if strings.HasPrefix(start.message, "==>") {
		return contextEnd
	}
	text := tidy(start.message + " " + more)
	kind, missing := classify(text, start.severity)
	path := ""
	if start.hasFile {
		path, _ = p.resolve(start.file)
	} else {
		path = p.currentPath()
	}
	line := start.line
	if line == noLine {
		line = contextLineNumber
	}
	p.add(Diagnostic{
		Severity: start.severity, Kind: kind, Source: "tex", Message: text,
		Path: path, Line: line, Package: packageName, Missing: missing, Context: context,
	})
	return max(contextEnd, moreEnd)
}

func detectWidth(lines []string) int {
	for _, line := range lines {
		if len(line) <= defaultLineWidth+1 {
			continue
		}
		u, b, c := columns(line)
		if u > defaultLineWidth+1 && !unwrappedLine.MatchString(line) &&
			b > defaultLineWidth+1 && c > defaultLineWidth+1 {
			return 0
		}
	}
	return defaultLineWidth
}

// Parse is parseLatexLog from @texfolia/latex-log.
func Parse(log string, options Options) []Diagnostic {
	lines := strings.Split(log, "\n")
	for i, line := range lines {
		lines[i] = strings.TrimSuffix(line, "\r")
	}
	width := options.LineWidth
	if width == 0 {
		width = detectWidth(lines)
	}
	if width > 0 {
		lines = unwrap(lines, width)
	}
	p := &parser{
		lines:    lines,
		options:  options,
		resolved: map[string]resolution{},
		index:    map[dedupeKey]int{},
		results:  []Diagnostic{},
	}
	bibSource := ""
	index := 0
	for index < len(lines) {
		line := lines[index]

		if start, ok := p.errorStart(line); ok {
			index = p.texErrorAt(index, start)
			continue
		}

		if runaway.MatchString(line) {
			index += 2
			continue
		}

		if m := warningHeader.FindStringSubmatchIndex(line); m != nil {
			header, _ := group(line, m, 1)
			owner, ok := group(line, m, 2)
			if !ok {
				owner, ok = group(line, m, 3)
			}
			if !ok {
				owner, ok = group(line, m, 4)
			}
			name := owner
			if !ok {
				name = header
				if header == "LaTeX Font" {
					name = "Font"
				}
			}
			more, end := p.continuation(index+1, name)
			message := tidy(line + " " + more)
			kind, missing := classify(message, "warning")
			at, endLine := lineFromText(message)
			p.add(Diagnostic{
				Severity: "warning", Kind: kind, Source: "tex", Message: message,
				Path: p.currentPath(), Line: at, EndLine: endLine, Package: owner, Missing: missing,
			})
			index = end
			continue
		}

		if m := badBox.FindStringSubmatchIndex(line); m != nil {
			kind, _ := group(line, m, 1)
			start, ok := group(line, m, 2)
			if !ok {
				start, ok = group(line, m, 4)
			}
			if !ok {
				start, ok = group(line, m, 6)
			}
			end, hasEnd := group(line, m, 3)
			if !hasEnd {
				end, hasEnd = group(line, m, 5)
			}
			severity := "info"
			if kind == "Over" {
				severity = "warning"
			}
			d := Diagnostic{
				Severity: severity, Kind: "bad-box", Source: "tex",
				Message: tidy(line[m[0]:m[1]]), Path: p.currentPath(), Line: noLine,
			}
			if ok {
				d.Line = number(start)
			}
			if hasEnd && end != start {
				n := number(end)
				d.EndLine = &n
			}
			p.add(d)
			index++
			for skipped := 0; index < len(lines) && jsTrim(lines[index]) != "" && skipped < 200; skipped++ {
				index++
			}
			continue
		}

		if missingCharacter.MatchString(line) {
			p.add(Diagnostic{
				Severity: "warning", Kind: "missing-character", Source: "tex",
				Message: jsTrim(line), Path: p.currentPath(),
			})
			index++
			continue
		}

		if m := noFile.FindStringSubmatch(line); m != nil {
			if !optionalFiles.MatchString(m[1]) {
				p.add(Diagnostic{
					Severity: "warning", Kind: "missing-file", Source: "tex",
					Message: jsTrim(line), Path: p.currentPath(), Missing: m[1],
				})
			}
			index++
			continue
		}

		if m := bibtexError.FindStringSubmatchIndex(line); m != nil {
			message, _ := group(line, m, 1)
			digits, hasNumber := group(line, m, 2)
			file, _ := group(line, m, 3)
			if message == "" && index > 0 {
				message = lines[index-1]
			}
			path, _ := p.resolve(file)
			d := Diagnostic{
				Severity: "error", Kind: "error", Source: "bibtex",
				Message: tidy(message), Path: path, Line: noLine,
			}
			if hasNumber {
				d.Line = number(digits)
			}
			p.add(d)
			index++
			for index < len(lines) && bibtexSkipped.MatchString(lines[index]) {
				index++
			}
			continue
		}

		if m := bibtexWarning.FindStringSubmatch(line); m != nil {
			next := ""
			if index+1 < len(lines) {
				next = lines[index+1]
			}
			message := tidy(m[1])
			kind, _ := classify(message, "warning")
			d := Diagnostic{Severity: "warning", Kind: kind, Source: "bibtex", Message: message, Line: noLine}
			where := bibtexLocation.FindStringSubmatch(next)
			if where != nil {
				d.Path, _ = p.resolve(where[2])
				d.Line = number(where[1])
			}
			p.add(d)
			if where != nil {
				index += 2
			} else {
				index++
			}
			continue
		}

		if bibtexFatal.MatchString(line) {
			message := tidy(line)
			_, missing := classify(message, "error")
			kind := "error"
			if missing != "" {
				kind = "missing-file"
			}
			p.add(Diagnostic{Severity: "error", Kind: kind, Source: "bibtex", Message: message, Missing: missing})
			index++
			continue
		}

		if m := biberSource.FindStringSubmatch(line); m != nil {
			bibSource = m[1]
			index++
			continue
		}

		if m := biberMessage.FindStringSubmatch(line); m != nil {
			message := tidy(m[2])
			var file string
			line := noLine
			if s := biberSubsystem.FindStringSubmatch(message); s != nil {
				file = s[1]
				original := bibSource
				if c := biberTempCopy.FindStringSubmatch(file); c != nil {
					original = c[1]
				}
				if original != "" {
					message = strings.Replace(message, file, original, 1)
				}
				file = original
				line = number(s[2])
			} else if f := biberFile.FindStringSubmatch(message); f != nil {
				file = f[1]
			}
			severity := "warning"
			if m[1] == "ERROR" {
				severity = "error"
			}
			kind, _ := classify(message, severity)
			d := Diagnostic{Severity: severity, Kind: kind, Source: "biber", Message: message, Line: line}
			if file != "" {
				d.Path, _ = p.resolve(file)
			}
			p.add(d)
			index++
			continue
		}

		if strings.ContainsAny(line, "()") && !latexmkLine.MatchString(line) {
			p.track(line)
		}
		index++
	}
	return p.results
}

// ParseJSON parses a log and encodes the diagnostics, as the compiler would
// put them in its response.
func ParseJSON(log string, options Options) ([]byte, error) {
	return json.Marshal(Parse(log, options))
}
