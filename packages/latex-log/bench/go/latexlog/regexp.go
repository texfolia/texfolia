package latexlog

import (
	"regexp"
	"strings"
)

// JavaScript's \s: ASCII whitespace, no-break and Unicode spaces, line and
// paragraph separators, and the byte order mark.
const jsSpace = `\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}`

// What JavaScript's "." matches: anything but a line terminator.
const jsDot = `[^\n\r\x{2028}\x{2029}]`

// js compiles a JavaScript regular expression (without lookaround or
// backreferences) with JavaScript's meaning of \s, \S and ".", so matches
// are the same as in the TypeScript parser.
func js(pattern string) *regexp.Regexp {
	var out strings.Builder
	inClass := false
	for i := 0; i < len(pattern); i++ {
		c := pattern[i]
		switch {
		case c == '\\' && i+1 < len(pattern):
			next := pattern[i+1]
			i++
			switch {
			case next == 's' && inClass:
				out.WriteString(jsSpace)
			case next == 's':
				out.WriteString("[" + jsSpace + "]")
			case next == 'S' && !inClass:
				out.WriteString("[^" + jsSpace + "]")
			default:
				out.WriteByte('\\')
				out.WriteByte(next)
			}
		case c == '[' && !inClass:
			inClass = true
			out.WriteByte(c)
		case c == ']' && inClass:
			inClass = false
			out.WriteByte(c)
		case c == '.' && !inClass:
			out.WriteString(jsDot)
		default:
			out.WriteByte(c)
		}
	}
	return regexp.MustCompile(out.String())
}

func isJSSpace(r rune) bool {
	switch {
	case r == '\t' || r == '\n' || r == '\v' || r == '\f' || r == '\r' || r == ' ':
		return true
	case r < 0x80:
		return false
	case r == 0xa0 || r == 0x1680 || (r >= 0x2000 && r <= 0x200a) || r == 0x2028 ||
		r == 0x2029 || r == 0x202f || r == 0x205f || r == 0x3000 || r == 0xfeff:
		return true
	}
	return false
}

// jsTrim is String.prototype.trim.
func jsTrim(s string) string { return strings.TrimFunc(s, isJSSpace) }

func jsTrimStart(s string) string { return strings.TrimLeftFunc(s, isJSSpace) }

// group returns submatch n, and whether it took part in the match.
func group(s string, m []int, n int) (string, bool) {
	if 2*n+1 >= len(m) || m[2*n] < 0 {
		return "", false
	}
	return s[m[2*n]:m[2*n+1]], true
}

// guarded is a regular expression with a cheap test that every match passes,
// so lines that fail the test skip the regular expression. The tests are what
// make the port faster than running each expression on every line.
type guarded struct {
	re  *regexp.Regexp
	may func(string) bool
}

func guard(re *regexp.Regexp, may func(string) bool) guarded { return guarded{re, may} }

func (g guarded) MatchString(s string) bool { return g.may(s) && g.re.MatchString(s) }

func (g guarded) FindStringSubmatch(s string) []string {
	if !g.may(s) {
		return nil
	}
	return g.re.FindStringSubmatch(s)
}

func (g guarded) FindStringSubmatchIndex(s string) []int {
	if !g.may(s) {
		return nil
	}
	return g.re.FindStringSubmatchIndex(s)
}

func prefix(p string) func(string) bool {
	return func(s string) bool { return strings.HasPrefix(s, p) }
}

func anyPrefix(ps ...string) func(string) bool {
	return func(s string) bool {
		for _, p := range ps {
			if strings.HasPrefix(s, p) {
				return true
			}
		}
		return false
	}
}

func contains(p string) func(string) bool {
	return func(s string) bool { return strings.Contains(s, p) }
}

func anyContains(ps ...string) func(string) bool {
	return func(s string) bool {
		for _, p := range ps {
			if strings.Contains(s, p) {
				return true
			}
		}
		return false
	}
}

// hasColonDigit is true when s has a colon followed by a digit, which
// fileLineError's ":<line>:" needs.
func hasColonDigit(s string) bool {
	for i := strings.IndexByte(s, ':'); i >= 0 && i+1 < len(s); {
		if s[i+1] >= '0' && s[i+1] <= '9' {
			return true
		}
		next := strings.IndexByte(s[i+1:], ':')
		if next < 0 {
			return false
		}
		i += next + 1
	}
	return false
}
