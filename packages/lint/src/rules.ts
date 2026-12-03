// Generated from crates/texfolia_core/src/rules.rs via texfolia_wasm.
import type { RuleMeta } from "./types.js";

/** Every lint rule, in the order they are documented. */
export const rules: readonly RuleMeta[] = [
  {
    code: "unmatched-environment",
    category: "correctness",
    level: "error",
    fix: "none",
    description:
      "Finds \\begin without a matching \\end, and \\end without a \\begin (ChkTeX 9, 10, 15, lacheck).",
  },
  {
    code: "unmatched-brace",
    category: "correctness",
    level: "error",
    fix: "none",
    description:
      "Finds { without a matching }, and } without a { (ChkTeX 9, 10, 17, lacheck).",
  },
  {
    code: "unmatched-math",
    category: "correctness",
    level: "error",
    fix: "none",
    description:
      "Finds math opened with $, $$, \\( or \\[ and not closed, or closed with the wrong delimiter (ChkTeX 16, 49, lacheck).",
  },
  {
    code: "unmatched-parenthesis",
    category: "suspicious",
    level: "warning",
    fix: "none",
    description:
      "Finds a parenthesis in running text that is never closed within its paragraph, or a closing one that was never opened (ChkTeX 9, 10, 17). List markers such as 1) and a) and smileys are left alone.",
  },
  {
    code: "missing-argument",
    category: "correctness",
    level: "error",
    fix: "none",
    description:
      "Finds commands such as \\frac, \\hat or \\section whose arguments are cut off by a closing brace, the end of math or a paragraph (ChkTeX 14).",
  },
  {
    code: "math-mode-command",
    category: "correctness",
    level: "error",
    fix: "mixed",
    description:
      "Finds math-only commands such as \\alpha, \\frac or ^ in text, and text-only ones such as \\item or \\section in math, which stop LaTeX with “Missing $ inserted” (ChkTeX 49). A lone symbol gets a safe fix that puts it in math.",
  },
  {
    code: "unescaped-delimiter",
    category: "correctness",
    level: "error",
    fix: "safe",
    description:
      "Finds \\left{ and \\right} written without a backslash before the brace; TeX reads the brace as a group and stops with “Missing delimiter” (ChkTeX 43).",
  },
  {
    code: "at-in-command",
    category: "correctness",
    level: "error",
    fix: "none",
    description:
      "Finds command names with @ outside \\makeatletter, where TeX reads \\foo@bar as \\foo followed by the text “@bar” (lacheck).",
  },
  {
    code: "command-space",
    category: "suspicious",
    level: "warning",
    fix: "safe",
    description:
      "Finds text macros such as \\LaTeX followed by a space, which TeX swallows (ChkTeX 1).",
  },
  {
    code: "font-declaration-argument",
    category: "suspicious",
    level: "warning",
    fix: "unsafe",
    description:
      "Finds font declarations such as \\bfseries{…} or \\em{…} used like commands; they change the font up to the end of the enclosing group, not just the braces (lacheck). The fix is unsafe: it changes how far the font reaches.",
  },
  {
    code: "script-braces",
    category: "suspicious",
    level: "warning",
    fix: "safe",
    description:
      "Finds ^ or _ followed by several digits without braces, such as 10^10, where only the first digit is raised or lowered, and x^(a+b), where only the parenthesis is (ChkTeX 25). Letters are left alone: x_ij is often meant as x_i j.",
  },
  {
    code: "unintended-command",
    category: "suspicious",
    level: "warning",
    fix: "mixed",
    description:
      "Finds an accent such as \\. or \\' with a space after it, which puts the accent on the next word's first letter, as in \\TeX\\. Right (ChkTeX 21). \\. becomes a period safely.",
  },
  {
    code: "ignored-text",
    category: "suspicious",
    level: "warning",
    fix: "mixed",
    description:
      "Finds text after \\end{verbatim} and similar environments on the same line, which LaTeX drops, and text after \\end{document} on its line (ChkTeX 31).",
  },
  {
    code: "mixed-quotes",
    category: "suspicious",
    level: "warning",
    fix: "none",
    description:
      "Finds an opening and a closing quote typed next to each other, such as `' or ''`, which is almost always a typo (ChkTeX 34).",
  },
  {
    code: "verbatim-tab",
    category: "suspicious",
    level: "warning",
    fix: "unsafe",
    description:
      "Finds tabs in verbatim and \\verb, which print as a single space and break the alignment (lacheck). The fix expands them to tab stops of 8 columns, unsafe because the editor's tab width may differ.",
  },
  {
    code: "math-double-dash",
    category: "suspicious",
    level: "warning",
    fix: "none",
    description:
      "Finds -- in math, which prints two minus signs; in text it's an en dash (ChkTeX 8).",
  },
  {
    code: "unused-suppression",
    category: "suspicious",
    level: "warning",
    fix: "safe",
    description:
      "Finds % texfolia-ignore comments that suppress nothing, or name rules that don't exist.",
  },
  {
    code: "nonbreaking-space",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a plain space before \\ref, \\eqref, \\pageref or \\cite, where ~ keeps the reference with its word (ChkTeX 2, lacheck).",
  },
  {
    code: "footnote-space",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a space before \\footnote, which shows up between the word and the footnote mark (ChkTeX 42, lacheck).",
  },
  {
    code: "label-space",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a space between a word and \\label or \\index, which can put the page reference on the wrong page (ChkTeX 24).",
  },
  {
    code: "ellipsis",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds ... typed as three periods in text, which are spaced too tightly; \\dots spaces them (ChkTeX 11, lacheck).",
  },
  {
    code: "math-dots",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds dots in math that don't fit their neighbors: \\ldots between operators such as + should be \\cdots, \\cdots between commas should be \\ldots, and ... should be one of them (ChkTeX 11, lacheck).",
  },
  {
    code: "abbreviation-spacing",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      'Finds abbreviations such as "e.g." or "Dr." followed by a plain space, which TeX stretches like the end of a sentence (ChkTeX 12, lacheck).',
  },
  {
    code: "sentence-spacing",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      'Finds a sentence that ends with a capital letter, as in "NASA. The", where TeX thinks the period ends an abbreviation; \\@ before the period restores the sentence space (ChkTeX 13, lacheck).',
  },
  {
    code: "space-before-punctuation",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a space before a comma or period (ChkTeX 26, lacheck). Other marks are left alone: French typography spaces them.",
  },
  {
    code: "space-around-tie",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a space next to ~, which makes a double space (ChkTeX 39, lacheck).",
  },
  {
    code: "spaced-hyphen",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a hyphen with spaces around it used as a dash, as in “word - word”; -- prints an en dash (ChkTeX 8).",
  },
  {
    code: "straight-double-quotes",
    category: "style",
    level: "warning",
    fix: "unsafe",
    description:
      'Finds "text" in straight double quotes, which TeX prints as two closing quotes (ChkTeX 18). The fix is unsafe: babel uses " for shorthands.',
  },
  {
    code: "opening-quote",
    category: "style",
    level: "warning",
    fix: "unsafe",
    description:
      "Finds a quotation opened with ' or '', which prints a closing quote (ChkTeX 32, lacheck). The fix is unsafe: the mark may be an apostrophe, as in 'tis.",
  },
  {
    code: "closing-quote",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a quotation closed with ` or `` after a word, which prints an opening quote (ChkTeX 33, lacheck).",
  },
  {
    code: "three-quotes",
    category: "style",
    level: "warning",
    fix: "mixed",
    description:
      "Finds three quotes in a row, such as ```, which run together; \\, between the double and the single quote separates them (ChkTeX 23). The fix for ''' is unsafe: which pair is the outer quote can't be told.",
  },
  {
    code: "acute-accent-quote",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds the acute accent ´ typed for an apostrophe or quote (ChkTeX 19).",
  },
  {
    code: "dotless-accent",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds an accent on i or j, as in \\'i or \\hat{i}, which keeps the dot under the accent; \\i, \\j, \\imath and \\jmath are dotless (ChkTeX 7).",
  },
  {
    code: "italic-correction",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds italic corrections \\/ that don't belong: before a period or comma, right after another \\/, or in upright text (ChkTeX 4, 5, 28, lacheck).",
  },
  {
    code: "missing-italic-correction",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a group such as {\\em word} that switches to italics and ends without \\/, so the last letter leans into what follows (ChkTeX 6, lacheck).",
  },
  {
    code: "times-symbol",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds dimensions such as 640x480 typed with the letter x; $\\times$ is the multiplication sign (ChkTeX 29).",
  },
  {
    code: "math-punctuation",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds a comma or period at the end of inline math, which belongs after it, and punctuation right after display math, which belongs inside it (ChkTeX 40, lacheck).",
  },
  {
    code: "math-operator",
    category: "style",
    level: "warning",
    fix: "safe",
    description:
      "Finds operators such as sin, log and max typed as plain letters in math, which LaTeX sets in italics as a product of variables (ChkTeX 35).",
  },
  {
    code: "display-math-dollars",
    category: "deprecated",
    level: "warning",
    fix: "safe",
    description:
      "Finds display math in $$ … $$, which is plain TeX and spaces equations inconsistently in LaTeX; \\[ … \\] is LaTeX's (ChkTeX 45, l2tabu).",
  },
  {
    code: "deprecated-font-command",
    category: "deprecated",
    level: "warning",
    fix: "mixed",
    description:
      "Finds the LaTeX 2.09 font switches \\bf, \\it, \\rm, \\sf, \\tt, \\sl and \\sc (l2tabu). {\\bf text} becomes \\textbf{text}, safely unless another font change is in or around the group; elsewhere the fix to \\bfseries is unsafe, because the old switches reset the rest of the font.",
  },
  {
    code: "eqnarray",
    category: "deprecated",
    level: "warning",
    fix: "none",
    description:
      "Finds the eqnarray environment, which spaces equations badly and can overprint equation numbers; align from amsmath replaces it (l2tabu).",
  },
  {
    code: "obsolete-package",
    category: "deprecated",
    level: "warning",
    fix: "none",
    description:
      "Finds packages that have been replaced, such as epsfig, subfigure, a4wide and times (l2tabu).",
  },
  {
    code: "number-range-dash",
    category: "pedantic",
    level: "off",
    fix: "unsafe",
    description:
      "Finds number ranges such as 10-20 written with a hyphen instead of an en dash, -- (ChkTeX 8). Off by default: a hyphen between numbers is sometimes right.",
  },
  {
    code: "spaced-em-dash",
    category: "pedantic",
    level: "off",
    fix: "unsafe",
    description:
      "Finds an em dash with spaces around it, as in “word --- word” (ChkTeX 8). Off by default: whether em dashes are spaced is house style.",
  },
  {
    code: "word-en-dash",
    category: "pedantic",
    level: "off",
    fix: "none",
    description:
      "Finds an en dash between two words, as in “star--shots”, where a hyphen joins compound words (ChkTeX 8). Off by default: pairs of names such as Cauchy--Schwarz take an en dash.",
  },
  {
    code: "script-letters",
    category: "pedantic",
    level: "off",
    fix: "unsafe",
    description:
      "Finds ^ or _ followed by several letters without braces, such as x_ij, where only the first letter is raised or lowered (ChkTeX 25). Off by default: A^TB means A^T B.",
  },
  {
    code: "delimiter-script",
    category: "pedantic",
    level: "off",
    fix: "none",
    description:
      "Finds a superscript or subscript on a closing parenthesis or bracket, as in (a+b)^2, which ChkTeX suggests bracing as {(a+b)}^2 (ChkTeX 3). Off by default: both forms are common.",
  },
  {
    code: "multiple-spaces",
    category: "pedantic",
    level: "off",
    fix: "safe",
    description:
      "Finds several spaces in a row in text, which print as one (ChkTeX 30). Off by default: they're often there to align the source.",
  },
  {
    code: "parenthesis-spacing",
    category: "pedantic",
    level: "off",
    fix: "safe",
    description:
      "Finds a parenthesis without a space outside it, as in word(note), or with one inside it, as in ( note ) (ChkTeX 36, 37). Off by default: word(s) and f(x) are fine.",
  },
  {
    code: "quote-punctuation",
    category: "pedantic",
    level: "off",
    fix: "unsafe",
    description:
      "Finds a period or comma inside closing quotes, as in ``word.'', where logical style puts it after them (ChkTeX 38). Off by default: American style puts it inside.",
  },
  {
    code: "inline-math-dollars",
    category: "pedantic",
    level: "off",
    fix: "safe",
    description:
      "Finds inline math in $ … $, which LaTeX also writes \\( … \\) (ChkTeX 46). Off by default: $ is the common form.",
  },
  {
    code: "tex-primitive",
    category: "pedantic",
    level: "off",
    fix: "none",
    description:
      "Finds TeX primitives such as \\vskip, \\advance and \\expandafter in the document, where LaTeX has its own commands (ChkTeX 41, lacheck). Off by default: they're common and often needed.",
  },
];

/** Rules by code. */
export const rulesByCode: ReadonlyMap<string, RuleMeta> = new Map(
  rules.map((rule) => [rule.code, rule]),
);
