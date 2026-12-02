package latexlog

import "strings"

// Hint is a plain-language explanation of a common message: 0 for none, or one
// more than its place in hints.
type Hint uint8

func (h Hint) String() string {
	if h == 0 {
		return ""
	}
	return hints[h-1].text
}

// between is /<before>.*<after>/, and word /<before>\S+<after>/.
func between(before, then string) func(string) bool {
	return func(m string) bool {
		return after(m, before, func(rest string) bool { return strings.Contains(rest, then) })
	}
}

func word(before, then string) func(string) bool {
	return func(m string) bool {
		return after(m, before, func(rest string) bool {
			n := nonSpaceEnd(rest)
			return n > 0 && strings.HasPrefix(rest[n:], then)
		})
	}
}

func contains(subs ...string) func(string) bool {
	return func(m string) bool { return containsAny(m, subs...) }
}

// The messages each hint explains. The first that matches wins, so the more
// specific come before the general. Their regular expressions are in
// hints_test.go, which checks each matcher against its own.
var hints = [...]struct {
	matches func(message string) bool
	text    string
}{
	{contains("Undefined control sequence"),
		"A command is misspelled, or the package that defines it isn't loaded. The undefined command is the last one on the error's source line."},
	{contains("Missing $ inserted"),
		"A math-only character or command, such as _, ^ or \\alpha, is outside math mode. Put it inside $...$, or escape it in text, as in \\_."},
	{contains("Display math should end with $$"),
		"A display equation is closed with the wrong delimiter. Close \\[ with \\], and $$ with $$."},
	{word("Environment ", " undefined"),
		"The environment's name is misspelled, or the package that defines it isn't loaded."},
	{func(m string) bool {
		return after(m, `\begin{`, func(rest string) bool {
			rest, ok := strings.CutPrefix(rest[max(strings.IndexByte(rest, '}'), 0):], "} on input line ")
			n := digitsEnd(rest)
			return ok && n > 0 && strings.HasPrefix(rest[n:], ` ended by \end{`)
		})
	},
		"The \\begin and \\end don't match. Check for a missing or misspelled \\end, or environments closed in the wrong order."},
	{contains(`\begin{document} ended by \end{`),
		"An \\end has no matching \\begin."},
	{contains(`Missing \begin{document}`),
		"Text or a command that typesets something is in the preamble. Move it after \\begin{document}."},
	{contains("Missing } inserted", "Extra }, or forgotten", "Too many }'s", "Missing { inserted"),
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
	{contains("Double superscript", "Double subscript"),
		"Two ^ or _ apply to the same thing. Group them with braces, as in x^{a^b}."},
	{func(m string) bool { return quotedFile(m, ".sty") || quotedFile(m, ".cls") },
		"The package or class isn't installed, or its name is misspelled."},
	{func(m string) bool {
		return quotedFile(m, "") || strings.Contains(m, "I can't find file") ||
			after(m, "No file ", func(rest string) bool {
				// \S+\.tex\b
				name := rest[:nonSpaceEnd(rest)]
				for at := 1; at+4 <= len(name); at++ {
					if name[at:at+4] == ".tex" && (at+4 == len(name) || !isWordByte(name[at+4])) {
						return true
					}
				}
				return false
			})
	},
		"The file doesn't exist at that path. Paths are relative to the main file's folder, and are case-sensitive."},
	{func(m string) bool {
		return after(m, `The font "`, func(rest string) bool {
			end := strings.IndexByte(rest, '"')
			return end > 0 && strings.HasPrefix(rest[end:], `" cannot be found`)
		}) || after(m, "Font ", func(rest string) bool {
			n := nonSpaceEnd(rest)
			return n > 0 && n < len(rest) && rest[n] == ' ' && strings.Contains(rest[n+1:], "not loadable")
		})
	},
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
	{func(m string) bool {
		return between("Citation ", " undefined")(m) || strings.Contains(m, "didn't find a database entry")
	},
		"The citation key isn't in the bibliography files, or the bibliography hasn't been processed yet."},
	{between("Reference ", " undefined"),
		"No \\label has this name, or the document needs another run to resolve it."},
	{between("Label ", " multiply defined"),
		"Two \\label commands use the same name."},
	{contains(`Overfull \hbox`),
		"A line sticks out into the margin. Rephrase it, allow hyphenation, or shrink the content."},
	{contains("Emergency stop", "job aborted"),
		"TeX stopped early. Fix the first error above this one."},
}

// quotedFile is /File `[^']+<extension>' not found/.
func quotedFile(m, extension string) bool {
	return after(m, "File `", func(rest string) bool {
		end := strings.IndexByte(rest, '\'')
		return end > len(extension) && strings.HasSuffix(rest[:end], extension) && strings.HasPrefix(rest[end:], "' not found")
	})
}

// hintFor explains a TeX, BibTeX or Biber message, if it is a common one.
func hintFor(message string) Hint {
	for i := range hints {
		if hints[i].matches(message) {
			return Hint(i + 1)
		}
	}
	return 0
}
