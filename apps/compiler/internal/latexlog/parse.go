package latexlog

import (
	"strings"
	"unicode/utf8"
)

// Options say how to read a log.
type Options struct {
	// Resolve maps a path as the log prints it to the caller's name for it, or
	// false for files the caller doesn't know about (such as installed
	// packages), whose messages keep no path. Without it, paths are reported
	// as printed, without quotes or a leading "./".
	Resolve func(path string) (string, bool)
	// MainFile is the path for messages whose file the log doesn't show, such
	// as when the start of the log is cut off. It isn't passed to Resolve.
	MainFile string
	// LineWidth is the column at which TeX wrapped the log's lines (its
	// max_print_line). 0 means 79 unless some line is longer, which means the
	// log wasn't wrapped. A negative width turns unwrapping off.
	LineWidth int
	// Hints adds a plain-language explanation to common messages.
	Hints bool
}

const defaultLineWidth = 79

// columnsFill reports whether TeX would have broken the line at width: some
// count of its columns (UTF-16 code units, bytes as pdfTeX counts, or
// characters as XeTeX counts) is the width, or one more as LuaTeX breaks some.
func columnsFill(line string, width int) bool {
	// No count is more than the bytes.
	if len(line) < width {
		return false
	}
	chars, units := 0, 0
	for _, r := range line {
		chars++
		units++
		if r > 0xffff {
			units++
		}
	}
	fills := func(n int) bool { return n == width || n == width+1 }
	// A short line, as TeX's own messages of a few characters, isn't wrapped.
	return units*4 >= width && (fills(units) || fills(len(line)) || fills(chars))
}

// startsEntry is /^(?:l\.\d+ |! |(?:LaTeX|Package \S+|Class \S+) (?:Warning|Error|Info):|(?:Over|Under)full \\[hv]box )/:
// the lines that start a message, so never continue a wrapped line.
func startsEntry(line string) bool {
	if line == "" {
		return false
	}
	switch line[0] {
	case '!':
		return strings.HasPrefix(line, "! ")
	case 'l':
		if len(line) < 4 || line[1] != '.' {
			return false
		}
		n := digitsEnd(line[2:])
		return n > 0 && 2+n < len(line) && line[2+n] == ' '
	case 'O':
		return strings.HasPrefix(line, "Overfull \\") && badBoxStart(line[10:])
	case 'U':
		return strings.HasPrefix(line, "Underfull \\") && badBoxStart(line[11:])
	case 'L':
		return strings.HasPrefix(line, "LaTeX ") && hasLevel(line[6:])
	case 'P', 'C':
		var rest string
		switch {
		case strings.HasPrefix(line, "Package "):
			rest = line[8:]
		case strings.HasPrefix(line, "Class "):
			rest = line[6:]
		default:
			return false
		}
		n := nonSpaceEnd(rest)
		return n > 0 && n < len(rest) && rest[n] == ' ' && hasLevel(rest[n+1:])
	}
	return false
}

// badBoxStart is /[hv]box /.
func badBoxStart(s string) bool {
	return len(s) >= 5 && (s[0] == 'h' || s[0] == 'v') && s[1:5] == "box "
}

// hasLevel is /^(?:Warning|Error|Info):/.
func hasLevel(s string) bool {
	return strings.HasPrefix(s, "Warning:") || strings.HasPrefix(s, "Error:") || strings.HasPrefix(s, "Info:")
}

// unwrap joins the lines TeX broke at width columns. LuaTeX breaks some lines
// one column later. A message that ends exactly at the width is followed by an
// empty line, which joining removes.
func unwrap(lines []string, width int) []string {
	full := func(index int) bool {
		line := lines[index]
		// An error's context lines fill the width too, and end with "..." when
		// TeX shortens them.
		return index+1 < len(lines) && columnsFill(line, width) && !strings.HasSuffix(line, "...") &&
			!startsEntry(lines[index+1])
	}
	result := make([]string, 0, len(lines))
	var buffer []byte
	buffering := false
	for index, line := range lines {
		if full(index) {
			buffer = append(buffer, line...)
			buffering = true
			continue
		}
		if buffering {
			buffer = append(buffer, line...)
			result = append(result, string(buffer))
			buffer, buffering = buffer[:0], false
		} else {
			result = append(result, line)
		}
	}
	if buffering {
		result = append(result, string(buffer))
	}
	return result
}

// detectWidth is 79, or 0 (don't unwrap) when some line is longer, as TeX's
// banner and latexmk's messages, which are never wrapped, are not.
func detectWidth(lines []string) int {
	for _, line := range lines {
		if len(line) <= defaultLineWidth+1 {
			continue
		}
		if strings.HasPrefix(line, "This is ") || strings.HasPrefix(line, "Latexmk") || strings.HasPrefix(line, "Rule '") {
			continue
		}
		// The counts are at most the bytes and at least the characters.
		if utf8.RuneCountInString(line) > defaultLineWidth+1 {
			return -1
		}
	}
	return defaultLineWidth
}

// unquote removes a name's quotes and leading "./" segments.
func unquote(path string) string {
	if len(path) >= 2 && path[0] == '"' && path[len(path)-1] == '"' && !hasTerminator(path) {
		path = path[1 : len(path)-1]
	}
	for strings.HasPrefix(path, "./") {
		path = path[2:]
	}
	return path
}

type openFile struct {
	name string
	// Parentheses that don't open a file are kept, so their ")" doesn't close
	// one.
	file bool
}

type resolution struct {
	path string
	ok   bool
}

type key struct {
	path     string
	line     int
	severity string
	message  string
}

type parser struct {
	lines    []string
	options  Options
	stack    []openFile
	resolved map[string]resolution
	results  []Diagnostic
	seen     map[key]int
	// The .bib file Biber is reading, for errors that name a temporary copy.
	bibSource string
	// Hints by message, with its digits replaced: see hint.
	hints map[string]string
}

// Parse reads a TeX transcript (the .log), with any BibTeX or Biber output
// (the .blg, or latexmk's) mixed in, into diagnostics, in the order the log
// reports them. Diagnostics that say the same thing at the same place are one.
func Parse(log string, options Options) []Diagnostic {
	lines := strings.Split(log, "\n")
	for i, line := range lines {
		if strings.HasSuffix(line, "\r") {
			lines[i] = line[:len(line)-1]
		}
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
		hints:    map[string]string{},
		seen:     make(map[key]int, len(lines)/32),
		results:  make([]Diagnostic, 0, len(lines)/32),
	}
	p.run()
	return p.results
}

func (p *parser) resolve(raw string) (string, bool) {
	path := unquote(raw)
	if p.options.Resolve != nil {
		return p.options.Resolve(path)
	}
	return path, true
}

// currentPath is the file TeX is reading: the innermost open one.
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
		return r.path
	}
	return p.options.MainFile
}

func (p *parser) pathOf(raw string) string {
	path, _ := p.resolve(raw)
	return path
}

// track follows the files TeX opens and closes on a line: "(name" opens one,
// and ")" closes the innermost. Names may be quoted.
func (p *parser) track(line string) {
	for i := 0; i < len(line); {
		switch line[i] {
		case ')':
			if len(p.stack) > 0 {
				p.stack = p.stack[:len(p.stack)-1]
			}
			i++
		case '(':
			if i+1 < len(line) && line[i+1] == '"' {
				if end := strings.IndexByte(line[i+2:], '"'); end >= 0 {
					name := line[i+1 : i+3+end]
					p.stack = append(p.stack, openFile{name, looksLikePath(name)})
					i += 3 + end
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
					if c == ' ' || (c >= '\t' && c <= '\r') {
						break
					}
					j++
					continue
				}
				r, size := utf8.DecodeRuneInString(line[j:])
				if isSpace(r) {
					break
				}
				j += size
			}
			name := line[i+1 : j]
			p.stack = append(p.stack, openFile{name, looksLikePath(name)})
			i = j
		default:
			i++
		}
	}
}

// add records a diagnostic, unless one says the same at the same place.
func (p *parser) add(d Diagnostic) {
	if p.options.Hints {
		d.Hint = p.hint(d.Message)
	}
	k := key{d.Path, d.Line, d.Severity, strings.TrimSuffix(d.Message, ".")}
	if existing, ok := p.seen[k]; ok {
		// Prefer the copy with TeX's source context.
		if p.results[existing].Context == "" && d.Context != "" {
			p.results[existing].Context = d.Context
		}
		return
	}
	p.seen[k] = len(p.results)
	p.results = append(p.results, d)
}

// hint explains a message. Messages repeat, differing only in numbers (a
// bad box's size, its lines), and the matchers only ask for "some digits", so
// the hint of a message is the hint of any with other digits.
func (p *parser) hint(message string) string {
	var buffer [160]byte
	if len(message) > len(buffer) {
		return hintFor(message)
	}
	shape := buffer[:len(message)]
	for i := 0; i < len(message); i++ {
		c := message[i]
		if isDigit(c) {
			c = '0'
		}
		shape[i] = c
	}
	if hint, ok := p.hints[string(shape)]; ok {
		return hint
	}
	hint := hintFor(message)
	// Messages that differ in more than numbers don't repeat.
	if len(p.hints) < 512 {
		p.hints[string(shape)] = hint
	}
	return hint
}

// continuation reads the lines that continue a message that starts at start:
// "(name)" and spaces for packages, classes and fonts, or an indent for
// LaTeX's own messages. It returns them joined, and the index after them.
func (p *parser) continuation(start int, name string) (string, int) {
	var parts []string
	index := start
	prefix := "(" + name + ")"
	for ; index < len(p.lines) && len(parts) < 20; index++ {
		line := p.lines[index]
		if strings.HasPrefix(line, prefix) && spaceEnd(line[len(prefix):]) > 0 {
			parts = append(parts, line[len(prefix)+spaceEnd(line[len(prefix):]):])
		} else if isIndented(line) && !isIndentedContext(line) {
			parts = append(parts, line)
		} else {
			break
		}
	}
	switch len(parts) {
	case 0:
		return "", index
	case 1:
		return parts[0], index
	}
	return strings.Join(parts, " "), index
}

type errorStart struct {
	message  string
	file     string
	hasFile  bool
	line     int // 0 when the number isn't a line
	severity string
}

// errorAt reads the start of a TeX error, in either format.
func (p *parser) errorAt(line string) (errorStart, bool) {
	if line == "" {
		return errorStart{}, false
	}
	if m, ok := matchFileLine(line); ok && looksLikePath(m.file) {
		severity := Error
		if m.severity == "warning" {
			severity = Warning
		}
		n, _ := number(m.line)
		return errorStart{message: m.message, file: m.file, hasFile: true, line: n, severity: severity}, true
	}
	if message, ok := matchTexError(line); ok {
		return errorStart{message: trim(message), severity: Error}, true
	}
	return errorStart{}, false
}

// errorContext finds a TeX error's source line: the "l.<n>" line after it,
// before the next message. end is the index of the line after the context, or
// of the next message when there's no context.
func (p *parser) errorContext(start int) (line int, context string, end int) {
	index := start
	for ; index < len(p.lines) && index < start+40; index++ {
		text := p.lines[index]
		if digits, before, ok := matchContext(text); ok {
			// TeX splits the source line where it stopped reading. The rest is
			// on the next line, indented to where the first ends.
			next := ""
			if index+1 < len(p.lines) {
				next = p.lines[index+1]
			}
			var after string
			if spaces := len(next) - len(strings.TrimLeft(next, " ")); spaces >= utf16Len(text) {
				after = next[utf16Len(text):]
			} else if spaces == len(next) {
				after = ""
			} else {
				after = trimStart(next)
			}
			n, _ := number(digits)
			return n, trim(strings.TrimSuffix(before+after, "^^M")), index + 2
		}
		if text == "" {
			continue
		}
		stop, isError := p.errorAt(text)
		_, _, isWarning := matchWarning(text)
		if isError || isWarning {
			// A missing file's error has no context; the emergency stop that
			// follows it has.
			if isError && isEmergencyStop(stop.message) {
				stopLine := stop.line
				if stopLine == 0 {
					stopLine, _, _ = p.errorContext(index + 1)
				}
				return stopLine, "", index
			}
			return 0, "", index
		}
	}
	return 0, "", p.skipTexContext(start)
}

// isEmergencyStop is /^Emergency stop\.?$/.
func isEmergencyStop(message string) bool {
	return message == "Emergency stop" || message == "Emergency stop."
}

// skipTexContext skips TeX's context lines ("<argument> ...", macro
// expansions).
func (p *parser) skipTexContext(start int) int {
	index := start
	for index < len(p.lines) && isTexContext(p.lines[index]) {
		index++
	}
	return index
}

// packageOf is the name in /^(?:Fatal )?(?:Package|Class|Module) (\S+) Error:/.
func packageOf(message string) string {
	message = strings.TrimPrefix(message, "Fatal ")
	for _, kind := range [...]string{"Package ", "Class ", "Module "} {
		if strings.HasPrefix(message, kind) {
			rest := message[len(kind):]
			n := nonSpaceEnd(rest)
			if n > 0 && strings.HasPrefix(rest[n:], " Error:") {
				return rest[:n]
			}
		}
	}
	return ""
}

// texError adds the TeX error that starts at index, and returns the index
// after it.
func (p *parser) texError(index int, start errorStart) int {
	packageName := packageOf(start.message)
	owner := packageName
	if owner == "" {
		owner = "LaTeX"
	}
	more, moreEnd := p.continuation(index+1, owner)
	contextLine, context, contextEnd := p.errorContext(moreEnd)
	// pdfTeX's and LuaTeX's closing remark isn't a problem of its own.
	if strings.HasPrefix(start.message, "==>") {
		return contextEnd
	}
	text := start.message
	if more != "" {
		text += " " + more
	}
	text = tidy(text)
	kind, missing := classify(text, start.severity)
	d := Diagnostic{
		Severity: start.severity, Kind: kind, Source: "tex", Message: text,
		Line: start.line, Package: packageName, Missing: missing, Context: context,
	}
	if start.hasFile {
		d.Path = p.pathOf(start.file)
	} else {
		d.Path = p.currentPath()
		d.Line = contextLine
	}
	p.add(d)
	// Context lines hold document text, whose parentheses aren't files.
	return max(contextEnd, moreEnd)
}

// lineFromText finds "on input line <n>", "at lines <n>--<m>" and the like in
// a message: the first "line <n>" or "lines <n>" after "at", with an optional
// "--<m>".
func lineFromText(text string) (line, end int) {
	for from := 0; ; {
		i := strings.Index(text[from:], "line")
		if i < 0 {
			return 0, 0
		}
		i += from
		j := i + 4
		if j < len(text) && text[j] == 's' && i >= 3 && text[i-3:i] == "at " {
			j++
		}
		if j+1 < len(text) && text[j] == ' ' && isDigit(text[j+1]) {
			e := j + 1 + digitsEnd(text[j+1:])
			line, _ = number(text[j+1 : e])
			if strings.HasPrefix(text[e:], "--") && e+2 < len(text) && isDigit(text[e+2]) {
				end, _ = number(text[e+2 : e+2+digitsEnd(text[e+2:])])
			}
			return line, end
		}
		from = i + 1
	}
}

// subsystem is /BibTeX subsystem: (.+?), line (\d+), / in a Biber message:
// the data source it parsed, and the line.
func subsystem(message string) (file, line string, ok bool) {
	for from := 0; ; {
		i := strings.Index(message[from:], "BibTeX subsystem: ")
		if i < 0 {
			return
		}
		i += from + 18
		for j := i + 1; j < len(message); j++ {
			k := strings.Index(message[j:], ", line ")
			if k < 0 {
				break
			}
			j += k
			n := digitsEnd(message[j+7:])
			if j > i && n > 0 && strings.HasPrefix(message[j+7+n:], ", ") {
				return message[i:j], message[j+7 : j+7+n], true
			}
		}
		from = i
	}
}

// originalSource is /([^/]+\.bib)_\d+\.utf8$/: the .bib file a converted copy
// of it, "<file>_<n>.utf8", was made from.
func originalSource(file string) string {
	rest, ok := strings.CutSuffix(file, ".utf8")
	if !ok {
		return ""
	}
	digits := len(rest) - len(strings.TrimRight(rest, "0123456789"))
	rest = rest[:len(rest)-digits]
	rest, ok = strings.CutSuffix(rest, "_")
	if !ok || digits == 0 || !strings.HasSuffix(rest, ".bib") {
		return ""
	}
	name := rest[strings.LastIndexByte(rest, '/')+1:]
	if len(name) < 5 {
		return ""
	}
	return name
}

// biberFile finds the .bib file a Biber message names:
// /(?:in file|Entry '[^']*' \() ?'?([^'()]+\.bib)'?/.
func biberFile(message string) string {
	if !strings.Contains(message, ".bib") {
		return ""
	}
	for i := 0; i < len(message); i++ {
		var rest string
		switch {
		case strings.HasPrefix(message[i:], "in file"):
			rest = message[i+7:]
		case strings.HasPrefix(message[i:], "Entry '"):
			q := strings.IndexByte(message[i+7:], '\'')
			if q < 0 || !strings.HasPrefix(message[i+7+q:], "' (") {
				continue
			}
			rest = message[i+7+q+3:]
		default:
			continue
		}
		for _, space := range [...]bool{true, false} {
			if space && !strings.HasPrefix(rest, " ") {
				continue
			}
			afterSpace := rest
			if space {
				afterSpace = rest[1:]
			}
			for _, quote := range [...]bool{true, false} {
				if quote && !strings.HasPrefix(afterSpace, "'") {
					continue
				}
				name := afterSpace
				if quote {
					name = afterSpace[1:]
				}
				end := strings.IndexAny(name, "'()")
				if end < 0 {
					end = len(name)
				}
				if bib := strings.LastIndex(name[:end], ".bib"); bib > 0 {
					return name[:bib+4]
				}
			}
		}
	}
	return ""
}

// run reads the lines.
func (p *parser) run() {
	lines := p.lines
	for index := 0; index < len(lines); {
		line := lines[index]
		if line == "" {
			index++
			continue
		}
		c := line[0]

		if c == '!' || strings.IndexByte(line, ':') >= 0 {
			if start, ok := p.errorAt(line); ok {
				index = p.texError(index, start)
				continue
			}
		}

		if c == 'R' && isRunaway(line) {
			// The next line is document text.
			index += 2
			continue
		}

		if header, owner, ok := matchWarning(line); ok {
			name := owner
			if name == "" {
				name = header
				if header == "LaTeX Font" {
					name = "Font"
				}
			}
			more, end := p.continuation(index+1, name)
			message := line
			if more != "" {
				message += " " + more
			}
			message = tidy(message)
			kind, missing := classify(message, Warning)
			at, endLine := lineFromText(message)
			p.add(Diagnostic{
				Severity: Warning, Kind: kind, Source: "tex", Message: message,
				Path: p.currentPath(), Line: at, EndLine: endLine, Package: owner, Missing: missing,
			})
			index = end
			continue
		}

		if c == 'O' || c == 'U' {
			if box, ok := matchBadBox(line); ok {
				severity := Info
				if box.over {
					severity = Warning
				}
				d := Diagnostic{
					Severity: severity, Kind: "bad-box", Source: "tex",
					Message: tidy(line[:box.end]), Path: p.currentPath(),
				}
				if box.start != "" {
					d.Line, _ = number(box.start)
				}
				if box.last != "" && box.last != box.start {
					d.EndLine, _ = number(box.last)
				}
				p.add(d)
				// The box's contents, which end at a blank line, are document text.
				index++
				for skipped := 0; index < len(lines) && skipped < 200 && lines[index] != "" && trim(lines[index]) != ""; skipped++ {
					index++
				}
				continue
			}
		}

		if c == 'M' && strings.HasPrefix(line, "Missing character: ") && !hasTerminator(line) {
			p.add(Diagnostic{
				Severity: Warning, Kind: "missing-character", Source: "tex",
				Message: trim(line), Path: p.currentPath(),
			})
			index++
			continue
		}

		if c == 'N' {
			if name, ok := matchNoFile(line); ok {
				if !optionalExtension(name) {
					p.add(Diagnostic{
						Severity: Warning, Kind: "missing-file", Source: "tex",
						Message: trim(line), Path: p.currentPath(), Missing: name,
					})
				}
				index++
				continue
			}
		}

		if strings.Contains(line, "---") {
			if m, ok := matchBibtexError(line); ok {
				message := m.message
				// Some messages are on the line above, such as "Repeated entry".
				if message == "" && index > 0 {
					message = lines[index-1]
				}
				d := Diagnostic{
					Severity: Error, Kind: "error", Source: "bibtex",
					Message: tidy(message), Path: p.pathOf(m.file),
				}
				if m.line != "" {
					d.Line, _ = number(m.line)
				}
				p.add(d)
				index++
				// The entry's text, quoted as " : ...", and BibTeX's notes about it.
				for index < len(lines) && isBibtexSkipped(lines[index]) {
					index++
				}
				continue
			}
		}

		if c == 'W' && strings.HasPrefix(line, "Warning--") && !hasTerminator(line) {
			message := tidy(line[9:])
			kind, _ := classify(message, Warning)
			d := Diagnostic{Severity: Warning, Kind: kind, Source: "bibtex", Message: message}
			next := ""
			if index+1 < len(lines) {
				next = lines[index+1]
			}
			digits, file, located := matchBibtexLocation(next)
			if located {
				d.Path = p.pathOf(file)
				d.Line, _ = number(digits)
			}
			p.add(d)
			index++
			if located {
				index++
			}
			continue
		}

		if (c == 'I') && isBibtexFatal(line) {
			message := tidy(line)
			_, missing := classify(message, Error)
			kind := Error
			if missing != "" {
				kind = "missing-file"
			}
			p.add(Diagnostic{Severity: Error, Kind: kind, Source: "bibtex", Message: message, Missing: missing})
			index++
			continue
		}

		if c == 'I' || c == '[' || c == 'B' {
			if source, ok := matchBiberSource(line); ok {
				p.bibSource = source
				index++
				continue
			}
		}

		if c == 'S' && line == "Sources for biber" {
			p.biberSources(index + 1)
			index++
			continue
		}

		if c == 'W' || c == 'E' || c == '[' || c == 'B' {
			if severity, text, ok := matchBiber(line); ok {
				p.biber(severity, tidy(text))
				index++
				continue
			}
		}

		// latexmk's own messages aren't part of the transcript.
		if strings.ContainsAny(line, "()") && !isLatexmkLine(line) {
			p.track(line)
		}
		index++
	}
}

// biberSources reads the data sources latexmk lists before it runs Biber
// ("Sources for biber", then each file indented by two spaces). Biber parses a
// copy of its data source under a hashed name, and doesn't say which, so a
// single .bib file names it.
func (p *parser) biberSources(start int) {
	var found []string
	for _, line := range p.lines[start:] {
		if !strings.HasPrefix(line, "  ") {
			break
		}
		if name := trim(line); strings.HasSuffix(name, ".bib") {
			found = append(found, name)
		}
	}
	if len(found) == 1 {
		p.bibSource = found[0]
	}
}

// biber adds a message from Biber.
func (p *parser) biber(severity, message string) {
	var file string
	var line int
	if source, digits, ok := subsystem(message); ok {
		// Biber parses a converted copy of the data source in a temporary
		// folder; older versions name it <file>_<n>.utf8.
		original := originalSource(source)
		if original == "" {
			original = p.bibSource
		}
		if original != "" {
			message = strings.Replace(message, source, original, 1)
		}
		file = original
		line, _ = number(digits)
	} else {
		file = biberFile(message)
	}
	kind, _ := classify(message, severity)
	d := Diagnostic{Severity: severity, Kind: kind, Source: "biber", Message: message, Line: line}
	if file != "" {
		d.Path = p.pathOf(file)
	}
	p.add(d)
}
