package latexlog

import (
	"strings"
	"unicode"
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

// fills reports whether TeX broke the line at width: its bytes (as pdfTeX
// counts) or its characters (as XeTeX counts) are the width, or one more, as
// LuaTeX breaks some lines.
func fills(line string, width int) bool {
	if n := len(line); n < width || n == width || n == width+1 {
		return n >= width
	}
	n := utf8.RuneCountInString(line)
	return n == width || n == width+1
}

// startsEntry reports whether a line starts a message, so never continues a
// wrapped one:
// /^(?:l\.\d+ |! |(?:LaTeX|Package \S+|Class \S+) (?:Warning|Error|Info):|(?:Over|Under)full \\[hv]box )/.
func startsEntry(line string) bool {
	level := func(s string) bool { return hasPrefix(s, "Warning:", "Error:", "Info:") }
	if digits, _, ok := matchContext(line); ok {
		return len(line) > 2+len(digits) && line[2+len(digits)] == ' '
	}
	for _, named := range [...]string{"Package ", "Class "} {
		if rest, ok := strings.CutPrefix(line, named); ok {
			n := nonSpaceEnd(rest)
			return n > 0 && n < len(rest) && rest[n] == ' ' && level(rest[n+1:])
		}
	}
	return hasPrefix(line, "! ", `Overfull \hbox `, `Overfull \vbox `, `Underfull \hbox `, `Underfull \vbox `) ||
		(strings.HasPrefix(line, "LaTeX ") && level(line[6:]))
}

// unwrap joins, in place, the lines TeX broke at width columns. A message that
// ends exactly at the width is followed by an empty line, which joining
// removes.
func unwrap(lines []string, width int) []string {
	joined := lines[:0]
	var buffer strings.Builder
	for index, line := range lines {
		// An error's context lines fill the width too, and end with "..." when
		// TeX shortens them.
		if index+1 < len(lines) && fills(line, width) && !strings.HasSuffix(line, "...") && !startsEntry(lines[index+1]) {
			buffer.WriteString(line)
			continue
		}
		if buffer.Len() > 0 {
			buffer.WriteString(line)
			line = buffer.String()
			buffer.Reset()
		}
		joined = append(joined, line)
	}
	return joined
}

// detectWidth is 79, or -1 (don't unwrap) when some line is longer, as TeX's
// banner and latexmk's messages, which are never wrapped, are not.
func detectWidth(lines []string) int {
	for _, line := range lines {
		if len(line) > 80 && !hasPrefix(line, "This is ", "Latexmk", "Rule '") && utf8.RuneCountInString(line) > 80 {
			return -1
		}
	}
	return 79
}

type openFile struct {
	name string
	// Parentheses that don't open a file are kept, so their ")" doesn't close
	// one.
	file bool
}

type key struct {
	path, message string
	line          int32
	severity      Severity
}

type parser struct {
	lines    []string
	options  Options
	stack    []openFile
	resolved map[string]string
	results  []Diagnostic
	seen     map[key]int32
	// The .bib file Biber is reading, for errors that name a temporary copy.
	bibSource string
	// Hints by message, with its digits replaced: see hint.
	hints map[string]Hint
}

// Parse reads a TeX transcript (the .log), with any BibTeX or Biber output
// (the .blg, or latexmk's) mixed in, into diagnostics, in the order the log
// reports them. Diagnostics that say the same thing at the same place are one.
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
		resolved: map[string]string{},
		seen:     make(map[key]int32, len(lines)/16),
		results:  make([]Diagnostic, 0, len(lines)/16),
		hints:    map[string]Hint{},
	}
	p.run()
	return p.results
}

func (p *parser) resolve(raw string) (string, bool) {
	if len(raw) >= 2 && raw[0] == '"' && raw[len(raw)-1] == '"' {
		raw = raw[1 : len(raw)-1]
	}
	for strings.HasPrefix(raw, "./") {
		raw = raw[2:]
	}
	if p.options.Resolve != nil {
		return p.options.Resolve(raw)
	}
	return raw, true
}

func (p *parser) pathOf(raw string) string {
	path, _ := p.resolve(raw)
	return path
}

// currentPath is the file TeX is reading: the innermost open one.
func (p *parser) currentPath() string {
	for i := len(p.stack) - 1; i >= 0; i-- {
		if entry := p.stack[i]; entry.file {
			path, ok := p.resolved[entry.name]
			if !ok {
				path = p.pathOf(entry.name)
				p.resolved[entry.name] = path
			}
			return path
		}
	}
	return p.options.MainFile
}

// track follows the files TeX opens and closes on a line: "(name" opens one,
// and ")" closes the innermost. Names may be quoted.
func (p *parser) track(line string) {
	for i := 0; i < len(line); i++ {
		switch line[i] {
		case ')':
			if len(p.stack) > 0 {
				p.stack = p.stack[:len(p.stack)-1]
			}
		case '(':
			rest := line[i+1:]
			n := end(rest, strings.IndexFunc(rest, endsName))
			if q := strings.IndexByte(rest[min(1, len(rest)):], '"'); strings.HasPrefix(rest, `"`) && q >= 0 {
				n = q + 2
			}
			p.stack = append(p.stack, openFile{rest[:n], looksLikePath(rest[:n])})
			i += n
		}
	}
}

// endsName is what ends a file's name after "(": a parenthesis, a quote or a
// space.
func endsName(r rune) bool { return r == '(' || r == ')' || r == '"' || !isNotSpace(r) }

// hint explains a message. Messages repeat, differing only in numbers (a
// bad box's size, its lines), and the matchers only ask for "some digits", so
// the hint of a message is the hint of any with other digits.
func (p *parser) hint(message string) Hint {
	var buffer [160]byte
	if len(message) > len(buffer) {
		return hintFor(message)
	}
	shape := buffer[:len(message)]
	for i := range len(message) {
		if shape[i] = message[i]; isDigit(shape[i]) {
			shape[i] = '0'
		}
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

// add records a diagnostic, unless one says the same at the same place.
func (p *parser) add(d Diagnostic) {
	if p.options.Hints {
		d.Hint = p.hint(d.Message)
	}
	k := key{d.Path, strings.TrimSuffix(d.Message, "."), d.Line, d.Severity}
	if existing, ok := p.seen[k]; ok {
		// Prefer the copy with TeX's source context.
		if p.results[existing].Context == "" {
			p.results[existing].Context = d.Context
		}
		return
	}
	p.seen[k] = int32(len(p.results))
	p.results = append(p.results, d)
}

// continuation reads the lines that continue a message that starts at start:
// "(name)" and spaces for packages, classes and fonts, or an indent for
// LaTeX's own messages. It returns them joined, and the index after them.
func (p *parser) continuation(start int, name string) (string, int) {
	prefix := "(" + name + ")"
	text, index := "", start
	for ; index < len(p.lines) && index < start+20; index++ {
		line := p.lines[index]
		if rest, ok := strings.CutPrefix(line, prefix); ok && spaceEnd(rest) > 0 {
			line = rest[spaceEnd(rest):]
		} else if !isIndented(line) {
			break
		}
		if text == "" {
			text = line
		} else {
			text += " " + line
		}
	}
	return text, index
}

type errorStart struct {
	message  string
	file     string // empty when not in -file-line-error format
	line     int32  // when in that format
	severity Severity
}

// errorAt reads the start of a TeX error, in either format.
func errorAt(line string) (errorStart, bool) {
	if m, ok := matchFileLine(line); ok && looksLikePath(m.file) {
		severity := Error
		if m.warning {
			severity = Warning
		}
		return errorStart{m.message, m.file, number(m.line), severity}, true
	}
	if message, ok := strings.CutPrefix(line, "! "); ok {
		return errorStart{message: strings.TrimSpace(message)}, true
	}
	return errorStart{}, false
}

// errorContext finds a TeX error's source line: the "l.<n>" line after it,
// before the next message. end is the index of the line after the context, or
// of the next message when there's no context.
func (p *parser) errorContext(start int) (line int32, context string, end int) {
	for index := start; index < len(p.lines) && index < start+40; index++ {
		text := p.lines[index]
		if digits, before, ok := matchContext(text); ok {
			// TeX splits the source line where it stopped reading. The rest is
			// on the next line, indented to where the first ends.
			next := ""
			if index+1 < len(p.lines) {
				next = p.lines[index+1]
			}
			after := strings.TrimLeft(next, " ")
			if indent := utf8.RuneCountInString(text); len(next)-len(after) >= indent {
				after = next[indent:]
			} else if after != "" {
				after = strings.TrimLeftFunc(after, unicode.IsSpace)
			}
			return number(digits), strings.TrimSpace(strings.TrimSuffix(before+after, "^^M")), index + 2
		}
		if text == "" {
			continue
		}
		stop, isError := errorAt(text)
		if _, _, isWarning := matchWarning(text); isError || isWarning {
			// A missing file's error has no context; the emergency stop that
			// follows it has.
			if !isError || (stop.message != "Emergency stop" && stop.message != "Emergency stop.") {
				return 0, "", index
			}
			if stop.line == 0 {
				stop.line, _, _ = p.errorContext(index + 1)
			}
			return stop.line, "", index
		}
	}
	end = start
	for end < len(p.lines) && isTexContext(p.lines[end]) {
		end++
	}
	return 0, "", end
}

// packageOf is the name in /^(?:Fatal )?(?:Package|Class|Module) (\S+) Error:/.
func packageOf(message string) string {
	message = strings.TrimPrefix(message, "Fatal ")
	for _, kind := range [...]string{"Package ", "Class ", "Module "} {
		if rest, ok := strings.CutPrefix(message, kind); ok {
			if n := nonSpaceEnd(rest); n > 0 && strings.HasPrefix(rest[n:], " Error:") {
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
	text := tidied(start.message, more)
	kind, missing := classify(text, kindOf(start.severity))
	d := Diagnostic{
		Severity: start.severity, Kind: kind, Source: TeX, Message: text,
		Line: start.line, Package: packageName, Missing: missing, Context: context,
	}
	if start.file != "" {
		d.Path = p.pathOf(start.file)
	} else {
		d.Path, d.Line = p.currentPath(), contextLine
	}
	p.add(d)
	// Context lines hold document text, whose parentheses aren't files.
	return max(contextEnd, moreEnd)
}

// lineFromText finds "on input line <n>", "at lines <n>--<m>" and the like in
// a message: the first "line <n>" or "at lines <n>", with an optional "--<m>".
func lineFromText(text string) (line, end int32) {
	after(text, "line", func(rest string) bool {
		if s, ok := strings.CutPrefix(rest, "s"); ok && strings.HasSuffix(text[:len(text)-len(rest)-4], "at ") {
			rest = s
		}
		rest, ok := strings.CutPrefix(rest, " ")
		n := digitsEnd(rest)
		if !ok || n == 0 {
			return false
		}
		line = number(rest[:n])
		if s, ok := strings.CutPrefix(rest[n:], "--"); ok && digitsEnd(s) > 0 {
			end = number(s[:digitsEnd(s)])
		}
		return true
	})
	return line, end
}

// kindOf is the kind of an error or a warning that is no more specific kind.
func kindOf(severity Severity) Kind {
	if severity == Warning {
		return KindWarning
	}
	return KindError
}

// tidied joins a message and its continuation lines, tidied.
func tidied(message, more string) string {
	if more == "" {
		return tidy(message)
	}
	return tidy(message + " " + more)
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
			if start, ok := errorAt(line); ok {
				index = p.texError(index, start)
				continue
			}
		}

		if hasPrefix(line, "Runaway argument?", "Runaway definition?", "Runaway preamble?", "Runaway text?") {
			// The next line is document text.
			index += 2
			continue
		}

		if header, owner, ok := matchWarning(line); ok {
			name := owner
			if name == "" {
				name = strings.Replace(header, "LaTeX Font", "Font", 1)
			}
			more, end := p.continuation(index+1, name)
			message := tidied(line, more)
			kind, missing := classify(message, KindWarning)
			at, endLine := lineFromText(message)
			p.add(Diagnostic{
				Severity: Warning, Kind: kind, Source: TeX, Message: message,
				Path: p.currentPath(), Line: at, EndLine: endLine, Package: owner, Missing: missing,
			})
			index = end
			continue
		}

		if box, ok := matchBadBox(line); ok {
			d := Diagnostic{Severity: Info, Kind: BadBox, Source: TeX, Message: tidy(line[:box.end]), Path: p.currentPath()}
			if box.over {
				d.Severity = Warning
			}
			d.Line = number(box.start)
			if box.last != box.start {
				d.EndLine = number(box.last)
			}
			p.add(d)
			// The box's contents, which end at a blank line, are document text.
			index++
			for skipped := 0; index < len(lines) && skipped < 200 && strings.TrimSpace(lines[index]) != ""; skipped++ {
				index++
			}
			continue
		}

		if strings.HasPrefix(line, "Missing character: ") {
			p.add(Diagnostic{Severity: Warning, Kind: MissingCharacter, Source: TeX, Message: strings.TrimSpace(line), Path: p.currentPath()})
			index++
			continue
		}

		if name, ok := matchNoFile(line); ok {
			if !optionalExtension(name) {
				p.add(Diagnostic{Severity: Warning, Kind: MissingFile, Source: TeX, Message: strings.TrimSpace(line), Path: p.currentPath(), Missing: name})
			}
			index++
			continue
		}

		if message, digits, file, ok := matchBibtexError(line); ok {
			// Some messages are on the line above, such as "Repeated entry".
			if message == "" && index > 0 {
				message = lines[index-1]
			}
			p.add(Diagnostic{Severity: Error, Kind: KindError, Source: BibTeX, Message: tidy(message), Path: p.pathOf(file), Line: number(digits)})
			// The entry's text, quoted as " : ...", and BibTeX's notes about it.
			for index++; index < len(lines) && hasPrefix(lines[index], " : ", "(Error may have been on previous line)", "I'm skipping whatever remains"); {
				index++
			}
			continue
		}

		if message, ok := strings.CutPrefix(line, "Warning--"); ok {
			message = tidy(message)
			kind, _ := classify(message, KindWarning)
			d := Diagnostic{Severity: Warning, Kind: kind, Source: BibTeX, Message: message}
			index++
			if index < len(lines) {
				if digits, file, ok := matchBibtexLocation(lines[index]); ok {
					d.Path, d.Line = p.pathOf(file), number(digits)
					index++
				}
			}
			p.add(d)
			continue
		}

		if hasPrefix(line, "I couldn't open file", "I couldn't open database file", "I couldn't open style file",
			"I couldn't open auxiliary file", `I found no \bibdata`, `I found no \bibstyle`, `I found no \citation`,
			`Illegal, another \bibdata command`, `Illegal, another \bibstyle command`) {
			message := tidy(line)
			d := Diagnostic{Severity: Error, Kind: KindError, Source: BibTeX, Message: message}
			if _, d.Missing = classify(message, KindError); d.Missing != "" {
				d.Kind = MissingFile
			}
			p.add(d)
			index++
			continue
		}

		if c == 'S' && line == "Sources for biber" {
			p.biberSources(index + 1)
		} else if strings.ContainsRune("I[BWE", rune(c)) && p.biberLine(line) {
			index++
			continue
		}

		// latexmk's own messages aren't part of the transcript.
		if strings.ContainsAny(line, "()") && !hasPrefix(line, "Latexmk", "Rule '", "Collected error summary") {
			p.track(line)
		}
		index++
	}
}

// biberLine reads a line of Biber's: the data source it reads, or a warning or
// an error.
func (p *parser) biberLine(line string) bool {
	rest := biberPrefix(line)
	if info, ok := strings.CutPrefix(rest, "INFO - "); ok {
		for _, lead := range [...]string{"Found BibTeX data source '", "Looking for bibtex file '"} {
			if name, ok := strings.CutPrefix(info, lead); ok && strings.IndexByte(name, '\'') > 0 {
				p.bibSource = name[:strings.IndexByte(name, '\'')]
				return true
			}
		}
	}
	if message, ok := strings.CutPrefix(rest, "ERROR - "); ok {
		p.biber(Error, tidy(message))
		return true
	}
	if message, ok := strings.CutPrefix(rest, "WARN - "); ok {
		p.biber(Warning, tidy(message))
		return true
	}
	return false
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
		if name := strings.TrimSpace(line); strings.HasSuffix(name, ".bib") {
			found = append(found, name)
		}
	}
	if len(found) == 1 {
		p.bibSource = found[0]
	}
}

// biber adds a message from Biber.
func (p *parser) biber(severity Severity, message string) {
	d := Diagnostic{Severity: severity, Source: Biber}
	file := ""
	// /BibTeX subsystem: (.+?), line (\d+), /: the data source Biber parsed,
	// which is a converted copy, and the line.
	if after(message, "BibTeX subsystem: ", func(rest string) bool {
		return after(rest[min(1, len(rest)):], ", line ", func(tail string) bool {
			n := digitsEnd(tail)
			if n == 0 || !strings.HasPrefix(tail[n:], ", ") {
				return false
			}
			file, d.Line = rest[:len(rest)-len(tail)-7], number(tail[:n])
			return true
		})
	}) {
		// Older versions name the copy <file>_<n>.utf8; newer ones hash it.
		original := p.bibSource
		if copy, ok := strings.CutSuffix(file, ".utf8"); ok {
			digits := len(copy) - len(strings.TrimRight(copy, "0123456789"))
			if name, ok := strings.CutSuffix(copy[:len(copy)-digits], "_"); ok && digits > 0 && strings.HasSuffix(name, ".bib") {
				if name = name[strings.LastIndexByte(name, '/')+1:]; len(name) > 4 {
					original = name
				}
			}
		}
		if original != "" {
			message = strings.Replace(message, file, original, 1)
		}
		file = original
	} else {
		// /(?:in file|Entry '[^']*' \() ?'?([^'()]+\.bib)'?/, leftmost.
		for i := 0; file == "" && strings.Contains(message, ".bib") && i < len(message); i++ {
			if rest, ok := strings.CutPrefix(message[i:], "in file"); ok {
				file = bibName(rest)
			} else if rest, ok := strings.CutPrefix(message[i:], "Entry '"); ok {
				if q := strings.IndexByte(rest, '\''); q >= 0 && strings.HasPrefix(rest[q:], "' (") {
					file = bibName(rest[q+3:])
				}
			}
		}
	}
	d.Message = message
	d.Kind, _ = classify(message, kindOf(severity))
	if file != "" {
		d.Path = p.pathOf(file)
	}
	p.add(d)
}

// bibName reads ` ?'?([^'()]+\.bib)`.
func bibName(s string) string {
	s = strings.TrimPrefix(strings.TrimPrefix(s, " "), "'")
	s = s[:end(s, strings.IndexAny(s, "'()"))]
	if i := strings.LastIndex(s, ".bib"); i > 0 {
		return s[:i+4]
	}
	return ""
}
