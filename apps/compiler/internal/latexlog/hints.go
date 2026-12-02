package latexlog

import "strings"

// hint is a plain-language explanation of a common message, and the matcher
// for the messages it explains. The first hint that matches wins, so the more
// specific ones come before the general ones.
type hint struct {
	matches func(message string) bool
	text    string
}

func contains(sub string) func(string) bool {
	return func(message string) bool { return strings.Contains(message, sub) }
}

func containsAny(subs ...string) func(string) bool {
	return func(message string) bool {
		for _, sub := range subs {
			if strings.Contains(message, sub) {
				return true
			}
		}
		return false
	}
}

// between is /<before>.*<after>/: before, then after somewhere later on the
// same line.
func between(before, after string) func(string) bool {
	return func(message string) bool {
		for from := 0; ; {
			i := strings.Index(message[from:], before)
			if i < 0 {
				return false
			}
			i += from + len(before)
			if indexLine(message[i:], after) >= 0 {
				return true
			}
			from = i - len(before) + 1
		}
	}
}

// word is /<before>(\S+)<after>/: a run of non-space characters between two
// literals.
func word(before, after string) func(string) bool {
	return func(message string) bool {
		for from := 0; ; {
			i := strings.Index(message[from:], before)
			if i < 0 {
				return false
			}
			i += from + len(before)
			if n := nonSpaceEnd(message[i:]); n > 0 && strings.HasPrefix(message[i+n:], after) {
				return true
			}
			from = i - len(before) + 1
		}
	}
}

// Their regular expressions are in hints_test.go, which checks each matcher
// against its own.
var hints = [...]hint{
	{contains("Undefined control sequence"),
		"A command is misspelled, or the package that defines it isn't loaded. The undefined command is the last one on the error's source line."},
	{contains("Missing $ inserted"),
		"A math-only character or command, such as _, ^ or \\alpha, is outside math mode. Put it inside $...$, or escape it in text, as in \\_."},
	{contains("Display math should end with $$"),
		"A display equation is closed with the wrong delimiter. Close \\[ with \\], and $$ with $$."},
	{word("Environment ", " undefined"),
		"The environment's name is misspelled, or the package that defines it isn't loaded."},
	{beginEndMismatch,
		"The \\begin and \\end don't match. Check for a missing or misspelled \\end, or environments closed in the wrong order."},
	{contains(`\begin{document} ended by \end{`),
		"An \\end has no matching \\begin."},
	{contains(`Missing \begin{document}`),
		"Text or a command that typesets something is in the preamble. Move it after \\begin{document}."},
	{containsAny("Missing } inserted", "Extra }, or forgotten", "Too many }'s", "Missing { inserted"),
		"The braces are unbalanced. Check that every { has a matching }."},
	{word(`Paragraph ended before \`, " was complete"),
		"A command's argument has a blank line in it, or is missing its closing brace."},
	{contains("Runaway argument"),
		"A command's argument is missing its closing brace."},
	{contains("Misplaced alignment tab character &"),
		"An & is outside a table or alignment. To print an ampersand, write \\&."},
	{contains(`Extra alignment tab has been changed to \cr`),
		"A table row has more cells than the column specification allows. Add a column, or remove an &."},
	{contains("There's no line here to end"),
		"A \\\\ line break is where no line is being typeset, such as after a blank line or at the start of a paragraph."},
	{containsAny("Double superscript", "Double subscript"),
		"Two ^ or _ apply to the same thing. Group them with braces, as in x^{a^b}."},
	{missingPackage,
		"The package or class isn't installed, or its name is misspelled."},
	{missingFile,
		"The file doesn't exist at that path. Paths are relative to the main file's folder, and are case-sensitive."},
	{missingFont,
		"The font isn't installed under that name. Check its spelling, or choose an installed font."},
	{contains("Option clash for package"),
		"The package is loaded twice with different options. Load it once, with all the options together."},
	{word(`Command \`, " already defined"),
		"Two packages, or a package and the document, define a command with the same name."},
	{contains("Can be used only in preamble"),
		"This command must come before \\begin{document}."},
	{contains("Illegal unit of measure"),
		"A length is missing its unit, such as pt, cm or em."},
	{contains("Missing number, treated as zero"),
		"A command expected a number or a length but didn't find one."},
	{contains(`Lonely \item`),
		"An \\item is outside a list. Put it inside itemize, enumerate or description."},
	{func(message string) bool {
		return between("Citation ", " undefined")(message) || strings.Contains(message, "didn't find a database entry")
	},
		"The citation key isn't in the bibliography files, or the bibliography hasn't been processed yet."},
	{between("Reference ", " undefined"),
		"No \\label has this name, or the document needs another run to resolve it."},
	{between("Label ", " multiply defined"),
		"Two \\label commands use the same name."},
	{contains(`Overfull \hbox`),
		"A line sticks out into the margin. Rephrase it, allow hyphenation, or shrink the content."},
	{containsAny("Emergency stop", "job aborted"),
		"TeX stopped early. Fix the first error above this one."},
}

// beginEndMismatch is /\\begin\{[^}]*\} on input line \d+ ended by \\end\{/.
func beginEndMismatch(message string) bool {
	for from := 0; ; {
		i := strings.Index(message[from:], `\begin{`)
		if i < 0 {
			return false
		}
		i += from + 7
		if end := strings.IndexByte(message[i:], '}'); end >= 0 {
			rest := message[i+end:]
			if strings.HasPrefix(rest, "} on input line ") {
				rest = rest[len("} on input line "):]
				if n := digitsEnd(rest); n > 0 && strings.HasPrefix(rest[n:], ` ended by \end{`) {
					return true
				}
			}
		}
		from = i - 6
	}
}

// missingPackage is /File `[^']+\.(?:sty|cls)' not found/.
func missingPackage(message string) bool {
	for from := 0; ; {
		i := strings.Index(message[from:], "File `")
		if i < 0 {
			return false
		}
		i += from + 6
		if end := strings.IndexByte(message[i:], '\''); end > 0 {
			name := message[i : i+end]
			if len(name) > 4 && (strings.HasSuffix(name, ".sty") || strings.HasSuffix(name, ".cls")) &&
				strings.HasPrefix(message[i+end:], "' not found") {
				return true
			}
		}
		from = i - 5
	}
}

// missingFile is
// /File `[^']+' not found|I can't find file|No file \S+\.tex\b/.
func missingFile(message string) bool {
	if strings.Contains(message, "I can't find file") {
		return true
	}
	for from := 0; ; {
		i := strings.Index(message[from:], "File `")
		if i < 0 {
			break
		}
		i += from + 6
		if end := strings.IndexByte(message[i:], '\''); end > 0 && strings.HasPrefix(message[i+end:], "' not found") {
			return true
		}
		from = i - 5
	}
	for from := 0; ; {
		i := strings.Index(message[from:], "No file ")
		if i < 0 {
			return false
		}
		i += from + 8
		name := message[i : i+nonSpaceEnd(message[i:])]
		// \S+ takes at least one character, then ".tex" ends a word.
		for at := 1; at+4 <= len(name); at++ {
			if name[at:at+4] == ".tex" && (at+4 == len(name) || !isWordByte(name[at+4])) {
				return true
			}
		}
		from = i - 7
	}
}

// missingFont is /The font "[^"]+" cannot be found|Font \S+ .*not loadable/.
func missingFont(message string) bool {
	for from := 0; ; {
		i := strings.Index(message[from:], `The font "`)
		if i < 0 {
			break
		}
		i += from + 10
		if end := strings.IndexByte(message[i:], '"'); end > 0 && strings.HasPrefix(message[i+end:], `" cannot be found`) {
			return true
		}
		from = i - 9
	}
	for from := 0; ; {
		i := strings.Index(message[from:], "Font ")
		if i < 0 {
			return false
		}
		i += from + 5
		if n := nonSpaceEnd(message[i:]); n > 0 && n < len(message[i:]) && message[i+n] == ' ' &&
			indexLine(message[i+n+1:], "not loadable") >= 0 {
			return true
		}
		from = i - 4
	}
}

// hintFor explains a TeX, BibTeX or Biber message, if it is a common one.
func hintFor(message string) string {
	for i := range hints {
		if hints[i].matches(message) {
			return hints[i].text
		}
	}
	return ""
}
