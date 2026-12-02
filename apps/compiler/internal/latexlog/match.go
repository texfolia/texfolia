package latexlog

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// Hand-written matchers for the shapes of TeX, BibTeX and Biber lines. They
// stand in for the regular expressions of the TypeScript parser this one
// replaced, which are an order of magnitude slower on a log's thousands of
// lines. Each says what it matches.

func isDigit(c byte) bool    { return c >= '0' && c <= '9' }
func isLetter(c byte) bool   { return c|0x20 >= 'a' && c|0x20 <= 'z' }
func isWordByte(c byte) bool { return isLetter(c) || isDigit(c) || c == '_' }
func isNotSpace(r rune) bool { return !unicode.IsSpace(r) }

// spaceEnd and nonSpaceEnd are the ends of the runs of spaces, and of
// anything else, at the start of s.
func spaceEnd(s string) int    { return end(s, strings.IndexFunc(s, isNotSpace)) }
func nonSpaceEnd(s string) int { return end(s, strings.IndexFunc(s, unicode.IsSpace)) }

func end(s string, i int) int {
	if i < 0 {
		return len(s)
	}
	return i
}

func digitsEnd(s string) int {
	i := 0
	for i < len(s) && isDigit(s[i]) {
		i++
	}
	return i
}

// number reads digits as a line number: 0 when they are none.
func number(digits string) int32 {
	n := 0
	for i := 0; i < len(digits); i++ {
		if n = n*10 + int(digits[i]-'0'); n > 1<<31-1 {
			return 0
		}
	}
	return int32(n)
}

// tidy collapses runs of whitespace to one space and trims the ends.
func tidy(s string) string {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= utf8.RuneSelf {
			r, size := utf8.DecodeRuneInString(s[i:])
			if !unicode.IsSpace(r) {
				i += size - 1
				continue
			}
		}
		if c >= utf8.RuneSelf || (c >= '\t' && c <= '\r') || (c == ' ' && (i == 0 || i == len(s)-1 || s[i+1] == ' ')) {
			return strings.Join(strings.Fields(s), " ")
		}
	}
	return s
}

func hasPrefix(s string, prefixes ...string) bool {
	for _, prefix := range prefixes {
		if strings.HasPrefix(s, prefix) {
			return true
		}
	}
	return false
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}

// after calls match with what follows each occurrence of sub in s, in turn,
// until it's true.
func after(s, sub string, match func(rest string) bool) bool {
	for from := 0; ; from++ {
		i := strings.Index(s[from:], sub)
		if i < 0 {
			return false
		}
		from += i
		if match(s[from+len(sub):]) {
			return true
		}
	}
}

// fileLine is a -file-line-error message:
// `[error: |warning: ]<file>:<line>:[<column>:] <message>`.
type fileLine struct {
	warning bool
	file    string
	line    string // digits
	message string
}

// matchFileLine reads a message in -file-line-error format. The file is a
// quoted name, a name without colons, or one with a drive letter.
func matchFileLine(line string) (fileLine, bool) {
	for _, prefix := range [...]string{"error:", "warning:"} {
		if rest, ok := strings.CutPrefix(line, prefix); ok {
			if m, ok := matchFileLineBody(rest[spaceEnd(rest):]); ok {
				m.warning = prefix == "warning:"
				return m, true
			}
		}
	}
	return matchFileLineBody(line)
}

func matchFileLineBody(s string) (fileLine, bool) {
	// "name"
	if strings.HasPrefix(s, `"`) {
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
	if !strings.Contains(s[:first], `"`) {
		if m, ok := matchLocation(s[:first], s[first:]); ok {
			return m, true
		}
	}
	// C:name, with the drive's colon.
	if next := strings.IndexByte(s[2:], ':'); first == 1 && isLetter(s[0]) && next > 0 && !strings.Contains(s[:2+next], `"`) {
		return matchLocation(s[:2+next], s[2+next:])
	}
	return fileLine{}, false
}

// matchLocation reads `:<line>:[<column>:]\s+<message>` after a file name.
func matchLocation(file, rest string) (fileLine, bool) {
	rest, ok := strings.CutPrefix(rest, ":")
	digits := digitsEnd(rest)
	if !ok || digits == 0 || digits == len(rest) || rest[digits] != ':' {
		return fileLine{}, false
	}
	line, rest := rest[:digits], rest[digits+1:]
	if column := digitsEnd(rest); column > 0 && column < len(rest) && rest[column] == ':' {
		rest = rest[column+1:]
	}
	space := spaceEnd(rest)
	if space == 0 {
		return fileLine{}, false
	}
	return fileLine{file: file, line: line, message: rest[space:]}, true
}

// matchContext is /^l\.(\d+)(?:\s(.*))?$/: the line TeX stopped on, and its
// source text up to where it stopped.
func matchContext(line string) (digits, text string, ok bool) {
	if !strings.HasPrefix(line, "l.") {
		return
	}
	end := 2 + digitsEnd(line[2:])
	if end == 2 {
		return
	}
	if end == len(line) {
		return line[2:end], "", true
	}
	r, size := utf8.DecodeRuneInString(line[end:])
	if !unicode.IsSpace(r) {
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
//	/^(LaTeX|LaTeX Font|LaTeX3|LaTeX NFSS|Package (\S+)|Class (\S+)|Module (\S+)|pdfTeX|XeTeX|LuaTeX|luaotfload) [Ww]arning(?: \([^)]*\))?:/
//
// It returns who reported it, as the line names it, and for packages, classes
// and modules their name.
func matchWarning(line string) (header, owner string, ok bool) {
	if len(line) < 13 || !strings.ContainsRune("LPCMpXl", rune(line[0])) || !strings.Contains(line, "arning") {
		return
	}
	for _, name := range warningNames {
		rest, found := strings.CutPrefix(line, name)
		if !found {
			continue
		}
		who := ""
		if strings.HasSuffix(name, " ") {
			n := nonSpaceEnd(rest)
			who, rest = rest[:n], rest[n:]
			if n == 0 {
				continue
			}
		}
		if rest, found = strings.CutPrefix(rest, " "); !found || len(rest) < 8 || rest[0]|0x20 != 'w' || rest[1:7] != "arning" {
			continue
		}
		rest = rest[7:]
		if strings.HasPrefix(rest, " (") {
			if close := strings.IndexByte(rest, ')'); close > 0 {
				rest = rest[close+1:]
			}
		}
		if strings.HasPrefix(rest, ":") {
			return name + who, who, true
		}
	}
	return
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
	rest, over := strings.CutPrefix(line, "Overfull \\")
	if !over {
		if rest, ok = strings.CutPrefix(line, "Underfull \\"); !ok {
			return m, false
		}
	}
	if len(rest) < 5 || (rest[0] != 'h' && rest[0] != 'v') || rest[1:5] != "box " || !strings.HasPrefix(rest[4:], " (") {
		return m, false
	}
	close := strings.IndexByte(rest, ')')
	if close < 0 {
		return m, false
	}
	m.over = over
	m.end = len(line) - len(rest) + close + 1
	rest = rest[close+1:]
	for _, lead := range [...]string{" in paragraph at lines ", " in alignment at lines ", " detected at line "} {
		s, found := strings.CutPrefix(rest, lead)
		a := digitsEnd(s)
		if !found || a == 0 {
			continue
		}
		if lead == " detected at line " {
			m.start, m.end = s[:a], m.end+len(lead)+a
			break
		}
		if b := digitsEnd(s[min(a+2, len(s)):]); strings.HasPrefix(s[a:], "--") && b > 0 {
			m.start, m.last, m.end = s[:a], s[a+2:a+2+b], m.end+len(lead)+a+2+b
			break
		}
	}
	if strings.HasPrefix(rest, ` has occurred while \output is active`) {
		m.end += 37
	}
	return m, true
}

// matchNoFile is /^No file (.+)\.$/: the name TeX didn't find.
func matchNoFile(line string) (string, bool) {
	if !strings.HasPrefix(line, "No file ") || len(line) < 10 || !strings.HasSuffix(line, ".") {
		return "", false
	}
	return line[8 : len(line)-1], true
}

// optionalExtension reports whether a missing file is one TeX reads only when
// it exists, whose absence is normal.
func optionalExtension(name string) bool {
	switch name := strings.ToLower(name); name[strings.LastIndexByte(name, '.')+1:] {
	case "aux", "toc", "lof", "lot", "bbl", "out", "nav", "snm", "vrb", "ind", "gls",
		"glo", "acr", "nls", "brf", "loa", "lol", "thm", "xdy", "bcf":
		return strings.Contains(name, ".")
	case "xml":
		return strings.HasSuffix(name, ".run.xml")
	}
	return false
}

// matchBibtexError is /^(.*?)---(?:line (\d+) of file|while reading file) (.+)$/.
func matchBibtexError(line string) (message, digits, file string, ok bool) {
	ok = after(line, "---", func(rest string) bool {
		message = line[:len(line)-len(rest)-3]
		if s, found := strings.CutPrefix(rest, "line "); found {
			digits = s[:digitsEnd(s)]
			file, found = strings.CutPrefix(s[len(digits):], " of file ")
			return digits != "" && found && file != ""
		}
		file, found := strings.CutPrefix(rest, "while reading file ")
		digits = ""
		return found && file != ""
	})
	return
}

// matchBibtexLocation is /^--line (\d+) of file (.+)$/.
func matchBibtexLocation(line string) (digits, file string, ok bool) {
	rest, found := strings.CutPrefix(line, "--line ")
	digits = rest[:digitsEnd(rest)]
	file, ok = strings.CutPrefix(rest[len(digits):], " of file ")
	return digits, file, found && digits != "" && ok && file != ""
}

// biberPrefix skips what may come before a Biber message: latexmk's "Biber
// error: " and Biber's own `[<n>] <where>> `.
func biberPrefix(line string) string {
	line = strings.TrimPrefix(strings.TrimPrefix(line, "Biber error: "), "Biber warning: ")
	if rest, ok := strings.CutPrefix(line, "["); ok {
		n := digitsEnd(rest)
		if where, ok := strings.CutPrefix(rest[n:], "] "); ok && n > 0 {
			if gt := strings.IndexByte(where, '>'); gt >= 0 && strings.HasPrefix(where[gt:], "> ") {
				return where[gt+2:]
			}
		}
	}
	return line
}

// looksLikePath reports whether text after "(" or before ":<line>:" names a
// file: a path with a directory, or a name with an extension.
func looksLikePath(text string) bool {
	if text == "" {
		return false
	}
	if hasPrefix(text, "./", "../", "/", "~/") || (len(text) >= 3 && isLetter(text[0]) && text[1] == ':' && (text[2] == '/' || text[2] == '\\')) {
		return true
	}
	if isDigit(text[0]) || nonSpaceEnd(text) < len(text) {
		return false
	}
	// /\.[A-Za-z][\w-]*$/ can only match at the last ".".
	dot := strings.LastIndexByte(text, '.')
	if dot < 0 || dot+1 >= len(text) || !isLetter(text[dot+1]) {
		return false
	}
	for i := dot + 2; i < len(text); i++ {
		if !isWordByte(text[i]) && text[i] != '-' {
			return false
		}
	}
	return true
}

// isIndented is /^ {4,}\S/ and not /^\s*l\.\d/: continuation lines of LaTeX's
// own messages.
func isIndented(line string) bool {
	spaces := len(line) - len(strings.TrimLeft(line, " "))
	if spaces < 4 || spaces == len(line) || spaceEnd(line) > spaces {
		return false
	}
	rest := line[spaces:]
	return !(len(rest) > 2 && rest[0] == 'l' && rest[1] == '.' && isDigit(rest[2]))
}

// isTexContext is /^(?:<[^>]*>|\\\S|\s*$)/: the lines TeX prints for the
// context of an error: "<argument> ...", macro expansions and blank lines.
func isTexContext(line string) bool {
	switch {
	case strings.HasPrefix(line, "<"):
		return strings.Contains(line, ">")
	case strings.HasPrefix(line, `\`):
		return len(line) > 1 && spaceEnd(line[1:]) == 0
	}
	return spaceEnd(line) == len(line)
}

// classify says what kind of problem a message reports, and for a missing
// file, package or font, what TeX looked for. fallback is the kind of a
// message that is none of those.
func classify(message string, fallback Kind) (kind Kind, missing string) {
	if name := missingFileName(message); name != "" {
		if strings.HasSuffix(name, ".sty") || strings.HasSuffix(name, ".cls") {
			return MissingPackage, name
		}
		return MissingFile, name
	}
	if name := missingFontName(message); name != "" {
		return MissingFont, name
	}
	switch {
	case strings.HasPrefix(message, "Missing character:"):
		return MissingCharacter, ""
	case quotedUndefined(message, "Citation ") || containsAny(message, "didn't find a database entry", "There were undefined citations"):
		return UndefinedCitation, ""
	case quotedUndefined(message, "Reference ") || strings.Contains(message, "There were undefined references"):
		return UndefinedReference, ""
	}
	return fallback, ""
}

// missingFileName finds the file a message says is missing:
//
//	File `name' not found | I can't find file `name' | No file name. |
//	I couldn't open [database |style |auxiliary ]file name
func missingFileName(message string) (name string) {
	quoted := func(suffix string) func(string) bool {
		return func(rest string) bool {
			if rest == "" || !strings.ContainsRune("`'\"", rune(rest[0])) {
				return false
			}
			end := strings.IndexAny(rest[1:], `'"`)
			if end < 1 || !strings.HasPrefix(rest[1+end:], suffix) {
				return false
			}
			name = rest[1 : 1+end]
			return true
		}
	}
	if after(message, "File ", quoted("' not found")) || after(message, "I can't find file ", quoted("'")) {
		return name
	}
	if name, ok := matchNoFile(message); ok {
		return name
	}
	after(message, "I couldn't open ", func(rest string) bool {
		for _, kind := range [...]string{"database ", "style ", "auxiliary "} {
			if s, ok := strings.CutPrefix(rest, kind); ok && strings.HasPrefix(s, "file ") {
				rest = s
			}
		}
		rest, ok := strings.CutPrefix(rest, "file ")
		name = rest[:nonSpaceEnd(rest)]
		return ok && name != ""
	})
	return name
}

// missingFontName finds the font a message says can't be found:
//
//	The font "name" cannot be found | Font \cs=[name:|file:]name... not loadable
func missingFontName(message string) (name string) {
	if after(message, `The font "`, func(rest string) bool {
		end := strings.IndexByte(rest, '"')
		name = rest[:max(end, 0)]
		return end > 0 && strings.HasPrefix(rest[end:], `" cannot be found`)
	}) {
		return name
	}
	if !strings.Contains(message, " not loadable") {
		return ""
	}
	after(message, "Font ", func(rest string) bool {
		// `[^=\s]+=(?:name:|file:)?([^:;\s]+).*? not loadable`
		eq := strings.IndexByte(rest, '=')
		if eq < 1 || nonSpaceEnd(rest[:eq]) < eq {
			return false
		}
		read := func(s string) bool {
			n := min(nonSpaceEnd(s), end(s, strings.IndexAny(s, ":;")))
			name = s[:n]
			return n > 0 && strings.Contains(s[n:], " not loadable")
		}
		rest = rest[eq+1:]
		for _, prefix := range [...]string{"name:", "file:"} {
			if s, ok := strings.CutPrefix(rest, prefix); ok && read(s) {
				return true
			}
		}
		return read(rest)
	})
	return name
}

// quotedUndefined is /<word>[`'"].*' (?:on page \S+ )?undefined/.
func quotedUndefined(s, word string) bool {
	return after(s, word, func(rest string) bool {
		if rest == "" || !strings.ContainsRune("`'\"", rune(rest[0])) {
			return false
		}
		return after(rest[1:], "'", func(rest string) bool {
			if page, ok := strings.CutPrefix(rest, " on page "); ok {
				rest = page[nonSpaceEnd(page):]
				if nonSpaceEnd(page) == 0 {
					return false
				}
			}
			return strings.HasPrefix(rest, " undefined")
		})
	})
}
