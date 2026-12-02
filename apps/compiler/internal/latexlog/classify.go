package latexlog

import "strings"

// classify says what kind of problem a message reports, and for a missing
// file, package or font, what TeX looked for. fallback is the kind of a
// message that is none of those.
func classify(message, fallback string) (kind, missing string) {
	if name := missingFileName(message); name != "" {
		if strings.HasSuffix(name, ".sty") || strings.HasSuffix(name, ".cls") {
			return "missing-package", name
		}
		return "missing-file", name
	}
	if name := missingFontName(message); name != "" {
		return "missing-font", name
	}
	switch {
	case strings.HasPrefix(message, "Missing character:"):
		return "missing-character", ""
	case undefinedCitation(message):
		return "undefined-citation", ""
	case undefinedReference(message):
		return "undefined-reference", ""
	}
	return fallback, ""
}

// missingFileName finds the file a message says is missing:
//
//	File `name' not found | I can't find file `name' | No file name. |
//	I couldn't open [database |style |auxiliary ]file name
func missingFileName(message string) string {
	if strings.Contains(message, "' not found") {
		for from := 0; ; {
			i := strings.Index(message[from:], "File ")
			if i < 0 {
				break
			}
			i += from
			if name, ok := quotedName(message[i+5:], "' not found"); ok {
				return name
			}
			from = i + 1
		}
	}
	if i := strings.Index(message, "I can't find file "); i >= 0 {
		for from := i; ; {
			j := strings.Index(message[from:], "I can't find file ")
			if j < 0 {
				break
			}
			j += from
			if name, ok := quotedName(message[j+18:], "'"); ok {
				return name
			}
			from = j + 1
		}
	}
	if name, ok := matchNoFile(message); ok {
		return name
	}
	for from := 0; ; {
		i := strings.Index(message[from:], "I couldn't open ")
		if i < 0 {
			break
		}
		i += from
		rest := message[i+16:]
		for _, kind := range [...]string{"database ", "style ", "auxiliary "} {
			if strings.HasPrefix(rest, kind) && strings.HasPrefix(rest[len(kind):], "file ") {
				rest = rest[len(kind):]
				break
			}
		}
		if strings.HasPrefix(rest, "file ") {
			rest = rest[5:]
			if end := nonSpaceEnd(rest); end > 0 {
				return rest[:end]
			}
		}
		from = i + 1
	}
	return ""
}

// quotedName reads `X<name>` followed by suffix, where X is a backquote or a
// quote, and the name has no quotes.
func quotedName(s, suffix string) (string, bool) {
	if s == "" || (s[0] != '`' && s[0] != '\'' && s[0] != '"') {
		return "", false
	}
	s = s[1:]
	end := strings.IndexAny(s, "'\"")
	if end < 1 || !strings.HasPrefix(s[end:], suffix) {
		return "", false
	}
	return s[:end], true
}

// missingFontName finds the font a message says can't be found:
//
//	The font "name" cannot be found | Font \cs=[name:|file:]name... not loadable
func missingFontName(message string) string {
	if strings.Contains(message, "cannot be found") {
		for from := 0; ; {
			i := strings.Index(message[from:], `The font "`)
			if i < 0 {
				break
			}
			i += from
			rest := message[i+10:]
			if end := strings.IndexByte(rest, '"'); end > 0 && strings.HasPrefix(rest[end:], `" cannot be found`) {
				return rest[:end]
			}
			from = i + 1
		}
	}
	if !strings.Contains(message, " not loadable") {
		return ""
	}
	for from := 0; ; {
		i := strings.Index(message[from:], "Font ")
		if i < 0 {
			return ""
		}
		i += from
		if name := notLoadableFont(message[i+5:]); name != "" {
			return name
		}
		from = i + 1
	}
}

// notLoadableFont reads `\?[^=\s]+=(?:name:|file:)?([^:;\s]+).*? not loadable`.
func notLoadableFont(s string) string {
	eq := 0
	for eq < len(s) && s[eq] != '=' {
		ok, _ := spaceAt(s, eq)
		if ok {
			return ""
		}
		eq++
	}
	if eq == 0 || eq == len(s) {
		return ""
	}
	rest := s[eq+1:]
	try := func(rest string) string {
		end := 0
		for end < len(rest) {
			if c := rest[end]; c == ':' || c == ';' {
				break
			}
			if ok, _ := spaceAt(rest, end); ok {
				break
			}
			end++
		}
		if end == 0 || indexLine(rest[end:], " not loadable") < 0 {
			return ""
		}
		return rest[:end]
	}
	for _, prefix := range [...]string{"name:", "file:"} {
		if strings.HasPrefix(rest, prefix) {
			if name := try(rest[len(prefix):]); name != "" {
				return name
			}
		}
	}
	return try(rest)
}

// undefinedCitation is
// /Citation [`'"].*' (?:on page \S+ )?undefined|didn't find a database entry|There were undefined citations/.
func undefinedCitation(s string) bool {
	return quotedUndefined(s, "Citation ") || strings.Contains(s, "didn't find a database entry") ||
		strings.Contains(s, "There were undefined citations")
}

// undefinedReference is
// /Reference [`'"].*' (?:on page \S+ )?undefined|There were undefined references/.
func undefinedReference(s string) bool {
	return quotedUndefined(s, "Reference ") || strings.Contains(s, "There were undefined references")
}

// quotedUndefined is /<word>[`'"].*' (?:on page \S+ )?undefined/.
func quotedUndefined(s, word string) bool {
	for from := 0; ; {
		i := strings.Index(s[from:], word)
		if i < 0 {
			return false
		}
		i += from
		j := i + len(word)
		if j < len(s) && (s[j] == '`' || s[j] == '\'' || s[j] == '"') {
			body := s[j+1:]
			for k := 0; k < len(body); k++ {
				if ok, _ := terminatorAt(body, k); ok {
					break
				}
				if body[k] == '\'' && undefinedAfter(body[k+1:]) {
					return true
				}
			}
		}
		from = i + 1
	}
}

func undefinedAfter(s string) bool {
	if strings.HasPrefix(s, " undefined") {
		return true
	}
	if strings.HasPrefix(s, " on page ") {
		rest := s[9:]
		n := nonSpaceEnd(rest)
		return n > 0 && strings.HasPrefix(rest[n:], " undefined")
	}
	return false
}
