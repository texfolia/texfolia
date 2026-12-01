package latexlog

import "regexp"

var hints = []struct {
	pattern *regexp.Regexp
	hint    string
}{
	{js(`Undefined control sequence`), "A command is misspelled, or the package that defines it isn't loaded. The undefined command is the last one on the error's source line."},
	{js(`Missing \$ inserted`), "A math-only character or command, such as _, ^ or \\alpha, is outside math mode. Put it inside $...$, or escape it in text, as in \\_."},
	{js(`Display math should end with \$\$`), "A display equation is closed with the wrong delimiter. Close \\[ with \\], and $$ with $$."},
	{js(`Environment (\S+) undefined`), "The environment's name is misspelled, or the package that defines it isn't loaded."},
	{js(`\\begin\{[^}]*\} on input line \d+ ended by \\end\{`), "The \\begin and \\end don't match. Check for a missing or misspelled \\end, or environments closed in the wrong order."},
	{js(`\\begin\{document\} ended by \\end\{`), "An \\end has no matching \\begin."},
	{js(`Missing \\begin\{document\}`), "Text or a command that typesets something is in the preamble. Move it after \\begin{document}."},
	{js(`Missing \} inserted|Extra \}, or forgotten|Too many \}'s|Missing \{ inserted`), "The braces are unbalanced. Check that every { has a matching }."},
	{js(`Paragraph ended before \\\S+ was complete`), "A command's argument has a blank line in it, or is missing its closing brace."},
	{js(`Runaway argument`), "A command's argument is missing its closing brace."},
	{js(`Misplaced alignment tab character &`), "An & is outside a table or alignment. To print an ampersand, write \\&."},
	{js(`Extra alignment tab has been changed to \\cr`), "A table row has more cells than the column specification allows. Add a column, or remove an &."},
	{js(`There's no line here to end`), "A \\\\ line break is where no line is being typeset, such as after a blank line or at the start of a paragraph."},
	{js(`Double (?:super|sub)script`), "Two ^ or _ apply to the same thing. Group them with braces, as in x^{a^b}."},
	{js("File `[^']+\\.(?:sty|cls)' not found"), "The package or class isn't installed, or its name is misspelled."},
	{js("File `[^']+' not found|I can't find file|No file \\S+\\.tex\\b"), "The file doesn't exist at that path. Paths are relative to the main file's folder, and are case-sensitive."},
	{js(`The font "[^"]+" cannot be found|Font \S+ .*not loadable`), "The font isn't installed under that name. Check its spelling, or choose an installed font."},
	{js(`Option clash for package`), "The package is loaded twice with different options. Load it once, with all the options together."},
	{js(`Command \\\S+ already defined`), "Two packages, or a package and the document, define a command with the same name."},
	{js(`Can be used only in preamble`), "This command must come before \\begin{document}."},
	{js(`Illegal unit of measure`), "A length is missing its unit, such as pt, cm or em."},
	{js(`Missing number, treated as zero`), "A command expected a number or a length but didn't find one."},
	{js(`Lonely \\item`), "An \\item is outside a list. Put it inside itemize, enumerate or description."},
	{js(`Citation .* undefined|didn't find a database entry`), "The citation key isn't in the bibliography files, or the bibliography hasn't been processed yet."},
	{js(`Reference .* undefined`), "No \\label has this name, or the document needs another run to resolve it."},
	{js(`Label .* multiply defined`), "Two \\label commands use the same name."},
	{js(`Overfull \\hbox`), "A line sticks out into the margin. Rephrase it, allow hyphenation, or shrink the content."},
	{js(`Emergency stop|job aborted`), "TeX stopped early. Fix the first error above this one."},
}

// HintFor is hintFor from @texfolia/latex-log.
func HintFor(message string) string {
	for _, h := range hints {
		if h.pattern.MatchString(message) {
			return h.hint
		}
	}
	return ""
}
