package latexlog

import (
	"strings"
	"unicode/utf8"
)

// The parser's text helpers follow JavaScript's meaning of whitespace and of
// "." in a regular expression, which the golden files were made with: \s
// includes the no-break and Unicode spaces and the byte order mark, and "."
// stops at any line terminator.

func isDigit(c byte) bool { return c >= '0' && c <= '9' }

func isLetter(c byte) bool { return c|0x20 >= 'a' && c|0x20 <= 'z' }

func isWordByte(c byte) bool { return isLetter(c) || isDigit(c) || c == '_' }

// isSpace reports whether r matches \s.
func isSpace(r rune) bool {
	switch {
	case r == ' ' || (r >= '\t' && r <= '\r'):
		return true
	case r < 0x80:
		return false
	}
	return r == 0xa0 || r == 0x1680 || (r >= 0x2000 && r <= 0x200a) || r == 0x2028 ||
		r == 0x2029 || r == 0x202f || r == 0x205f || r == 0x3000 || r == 0xfeff
}

// spaceAt reports whether s has a \s character at byte i, and its length.
func spaceAt(s string, i int) (bool, int) {
	c := s[i]
	if c < utf8.RuneSelf {
		return c == ' ' || (c >= '\t' && c <= '\r'), 1
	}
	r, size := utf8.DecodeRuneInString(s[i:])
	return isSpace(r), size
}

// spaceEnd is the end of the run of \s characters at the start of s.
func spaceEnd(s string) int {
	for i := 0; i < len(s); {
		ok, size := spaceAt(s, i)
		if !ok {
			return i
		}
		i += size
	}
	return len(s)
}

// nonSpaceEnd is the end of the run of \S characters at the start of s.
func nonSpaceEnd(s string) int {
	for i := 0; i < len(s); {
		ok, size := spaceAt(s, i)
		if ok {
			return i
		}
		i += size
	}
	return len(s)
}

func hasSpace(s string) bool { return nonSpaceEnd(s) < len(s) }

func trim(s string) string      { return strings.TrimFunc(s, isSpace) }
func trimStart(s string) string { return strings.TrimLeftFunc(s, isSpace) }

// terminatorAt reports whether s has a line terminator at byte i (which "."
// doesn't match), and its length.
func terminatorAt(s string, i int) (bool, int) {
	switch c := s[i]; {
	case c == '\n' || c == '\r':
		return true, 1
	case c == 0xe2 && i+2 < len(s) && s[i+1] == 0x80 && (s[i+2] == 0xa8 || s[i+2] == 0xa9):
		return true, 3
	}
	return false, 0
}

func hasTerminator(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] < 0x20 || s[i] == 0xe2 {
			if ok, _ := terminatorAt(s, i); ok {
				return true
			}
		}
	}
	return false
}

// runEnd is the end of the run of digits at the start of s.
func digitsEnd(s string) int {
	i := 0
	for i < len(s) && isDigit(s[i]) {
		i++
	}
	return i
}

// number reads the digits as a line number. ok is false when they are not
// in JavaScript's safe integer range or are not a line (below 1).
func number(digits string) (n int, ok bool) {
	if len(digits) > 16 {
		for len(digits) > 1 && digits[0] == '0' {
			digits = digits[1:]
		}
		if len(digits) > 16 {
			return 0, false
		}
	}
	for i := 0; i < len(digits); i++ {
		n = n*10 + int(digits[i]-'0')
	}
	if n < 1 || n > 1<<53-1 {
		return 0, false
	}
	return n, true
}

// utf16Len is the length JavaScript gives s.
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

// tidy collapses runs of whitespace to one space and trims the ends, as
// message.replace(/\s+/g, " ").trim() does.
func tidy(s string) string {
	if !tidyNeeded(s) {
		return s
	}
	var out strings.Builder
	out.Grow(len(s))
	space := false
	for _, r := range s {
		if isSpace(r) {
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

// tidyNeeded reports whether tidy would change s: whitespace other than
// single spaces between words, or any non-ASCII byte (which might be a space).
func tidyNeeded(s string) bool {
	if s == "" {
		return false
	}
	if s[0] == ' ' || s[len(s)-1] == ' ' {
		return true
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= utf8.RuneSelf || (c >= '\t' && c <= '\r') || (c == ' ' && s[i+1] == ' ') {
			return true
		}
	}
	return false
}

// indexLine is strings.Index for text that "." could span: it finds sub only
// before the first line terminator.
func indexLine(s, sub string) int {
	i := strings.Index(s, sub)
	if i < 0 {
		return -1
	}
	if hasTerminator(s[:i]) {
		return -1
	}
	return i
}
