//! Every lint rule's metadata: its code, category, default level, fixes and
//! description. The checks themselves run in one pass in `lint.rs`.

use serde::Serialize;

use crate::RuleLevel;

/// What kind of problem a rule finds, as in oxlint and Biome. Correctness
/// problems break the document; suspicious ones are probably mistakes; style
/// and deprecated ones are typographic conventions and outdated LaTeX;
/// pedantic rules are often right but can't be made precise, so they start off.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    Correctness,
    Suspicious,
    Style,
    Deprecated,
    Pedantic,
}

/// Which fixes a rule offers: only safe ones, only unsafe ones, some of each,
/// or none.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FixKind {
    Safe,
    Unsafe,
    Mixed,
    None,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct RuleMeta {
    /// The rule's code: its name in `[lint.rules]` and in suppressions.
    pub code: &'static str,
    pub category: Category,
    /// Its level when `[lint.rules]` doesn't set one.
    pub level: RuleLevel,
    pub fix: FixKind,
    /// What it checks, in one sentence or two, with the ChkTeX warning
    /// numbers and lacheck checks it covers.
    pub description: &'static str,
}

macro_rules! rules {
    ($($variant:ident: $code:literal, $category:ident, $level:ident, $fix:ident, $description:literal;)*) => {
        /// A lint rule.
        #[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Hash)]
        #[repr(u8)]
        pub enum Rule {
            $($variant,)*
        }

        /// Every rule, in the order they're documented.
        pub const RULES: &[RuleMeta] = &[
            $(RuleMeta {
                code: $code,
                category: Category::$category,
                level: RuleLevel::$level,
                fix: FixKind::$fix,
                description: $description,
            },)*
        ];

        impl Rule {
            pub const ALL: &[Rule] = &[$(Rule::$variant,)*];
        }
    };
}

rules! {
    UnmatchedEnvironment: "unmatched-environment", Correctness, Error, None,
        r"Finds \begin without a matching \end, and \end without a \begin (ChkTeX 9, 10, 15, lacheck).";
    UnmatchedBrace: "unmatched-brace", Correctness, Error, None,
        "Finds { without a matching }, and } without a { (ChkTeX 9, 10, 17, lacheck).";
    UnmatchedMath: "unmatched-math", Correctness, Error, None,
        r"Finds math opened with $, $$, \( or \[ and not closed, or closed with the wrong delimiter (ChkTeX 16, 49, lacheck).";
    UnmatchedParenthesis: "unmatched-parenthesis", Suspicious, Warning, None,
        r"Finds a parenthesis in running text that is never closed within its paragraph, or a closing one that was never opened (ChkTeX 9, 10, 17). List markers such as 1) and a) and smileys are left alone.";
    MissingArgument: "missing-argument", Correctness, Error, None,
        r"Finds commands such as \frac, \hat or \section whose arguments are cut off by a closing brace, the end of math or a paragraph (ChkTeX 14).";
    MathModeCommand: "math-mode-command", Correctness, Error, Mixed,
        r"Finds math-only commands such as \alpha, \frac or ^ in text, and text-only ones such as \item or \section in math, which stop LaTeX with “Missing $ inserted” (ChkTeX 49). A lone symbol gets a safe fix that puts it in math.";
    UnescapedDelimiter: "unescaped-delimiter", Correctness, Error, Safe,
        r"Finds \left{ and \right} written without a backslash before the brace; TeX reads the brace as a group and stops with “Missing delimiter” (ChkTeX 43).";
    AtInCommand: "at-in-command", Correctness, Error, None,
        r"Finds command names with @ outside \makeatletter, where TeX reads \foo@bar as \foo followed by the text “@bar” (lacheck).";
    CommandSpace: "command-space", Suspicious, Warning, Safe,
        r"Finds text macros such as \LaTeX followed by a space, which TeX swallows (ChkTeX 1).";
    FontDeclarationArgument: "font-declaration-argument", Suspicious, Warning, Unsafe,
        r"Finds font declarations such as \bfseries{…} or \em{…} used like commands; they change the font up to the end of the enclosing group, not just the braces (lacheck). The fix is unsafe: it changes how far the font reaches.";
    ScriptBraces: "script-braces", Suspicious, Warning, Safe,
        "Finds ^ or _ followed by several digits without braces, such as 10^10, where only the first digit is raised or lowered, and x^(a+b), where only the parenthesis is (ChkTeX 25). Letters are left alone: x_ij is often meant as x_i j.";
    UnintendedCommand: "unintended-command", Suspicious, Warning, Mixed,
        r"Finds an accent such as \. or \' with a space after it, which puts the accent on the next word's first letter, as in \TeX\. Right (ChkTeX 21). \. becomes a period safely.";
    IgnoredText: "ignored-text", Suspicious, Warning, Mixed,
        r"Finds text after \end{verbatim} and similar environments on the same line, which LaTeX drops, and text after \end{document} on its line (ChkTeX 31).";
    MixedQuotes: "mixed-quotes", Suspicious, Warning, None,
        "Finds an opening and a closing quote typed next to each other, such as `' or ''`, which is almost always a typo (ChkTeX 34).";
    VerbatimTab: "verbatim-tab", Suspicious, Warning, Unsafe,
        r"Finds tabs in verbatim and \verb, which print as a single space and break the alignment (lacheck). The fix expands them to tab stops of 8 columns, unsafe because the editor's tab width may differ.";
    MathDoubleDash: "math-double-dash", Suspicious, Warning, None,
        "Finds -- in math, which prints two minus signs; in text it's an en dash (ChkTeX 8).";
    UnusedSuppression: "unused-suppression", Suspicious, Warning, Safe,
        "Finds % texfolia-ignore comments that suppress nothing, or name rules that don't exist.";
    NonbreakingSpace: "nonbreaking-space", Style, Warning, Safe,
        r"Finds a plain space before \ref, \eqref, \pageref or \cite, where ~ keeps the reference with its word (ChkTeX 2, lacheck).";
    FootnoteSpace: "footnote-space", Style, Warning, Safe,
        r"Finds a space before \footnote, which shows up between the word and the footnote mark (ChkTeX 42, lacheck).";
    LabelSpace: "label-space", Style, Warning, Safe,
        r"Finds a space between a word and \label or \index, which can put the page reference on the wrong page (ChkTeX 24).";
    Ellipsis: "ellipsis", Style, Warning, Safe,
        r"Finds ... typed as three periods in text, which are spaced too tightly; \dots spaces them (ChkTeX 11, lacheck).";
    MathDots: "math-dots", Style, Warning, Safe,
        r"Finds dots in math that don't fit their neighbors: \ldots between operators such as + should be \cdots, \cdots between commas should be \ldots, and ... should be one of them (ChkTeX 11, lacheck).";
    AbbreviationSpacing: "abbreviation-spacing", Style, Warning, Safe,
        r#"Finds abbreviations such as "e.g." or "Dr." followed by a plain space, which TeX stretches like the end of a sentence (ChkTeX 12, lacheck)."#;
    SentenceSpacing: "sentence-spacing", Style, Warning, Safe,
        r#"Finds a sentence that ends with a capital letter, as in "NASA. The", where TeX thinks the period ends an abbreviation; \@ before the period restores the sentence space (ChkTeX 13, lacheck)."#;
    SpaceBeforePunctuation: "space-before-punctuation", Style, Warning, Safe,
        "Finds a space before a comma or period (ChkTeX 26, lacheck). Other marks are left alone: French typography spaces them.";
    SpaceAroundTie: "space-around-tie", Style, Warning, Safe,
        "Finds a space next to ~, which makes a double space (ChkTeX 39, lacheck).";
    SpacedHyphen: "spaced-hyphen", Style, Warning, Safe,
        "Finds a hyphen with spaces around it used as a dash, as in “word - word”; -- prints an en dash (ChkTeX 8).";
    StraightDoubleQuotes: "straight-double-quotes", Style, Warning, Unsafe,
        r#"Finds "text" in straight double quotes, which TeX prints as two closing quotes (ChkTeX 18). The fix is unsafe: babel uses " for shorthands."#;
    OpeningQuote: "opening-quote", Style, Warning, Unsafe,
        "Finds a quotation opened with ' or '', which prints a closing quote (ChkTeX 32, lacheck). The fix is unsafe: the mark may be an apostrophe, as in 'tis.";
    ClosingQuote: "closing-quote", Style, Warning, Safe,
        "Finds a quotation closed with ` or `` after a word, which prints an opening quote (ChkTeX 33, lacheck).";
    ThreeQuotes: "three-quotes", Style, Warning, Mixed,
        r"Finds three quotes in a row, such as ```, which run together; \, between the double and the single quote separates them (ChkTeX 23). The fix for ''' is unsafe: which pair is the outer quote can't be told.";
    AcuteAccentQuote: "acute-accent-quote", Style, Warning, Safe,
        "Finds the acute accent ´ typed for an apostrophe or quote (ChkTeX 19).";
    DotlessAccent: "dotless-accent", Style, Warning, Safe,
        r"Finds an accent on i or j, as in \'i or \hat{i}, which keeps the dot under the accent; \i, \j, \imath and \jmath are dotless (ChkTeX 7).";
    ItalicCorrection: "italic-correction", Style, Warning, Safe,
        r"Finds italic corrections \/ that don't belong: before a period or comma, right after another \/, or in upright text (ChkTeX 4, 5, 28, lacheck).";
    MissingItalicCorrection: "missing-italic-correction", Style, Warning, Safe,
        r"Finds a group such as {\em word} that switches to italics and ends without \/, so the last letter leans into what follows (ChkTeX 6, lacheck).";
    TimesSymbol: "times-symbol", Style, Warning, Safe,
        r"Finds dimensions such as 640x480 typed with the letter x; $\times$ is the multiplication sign (ChkTeX 29).";
    MathPunctuation: "math-punctuation", Style, Warning, Safe,
        "Finds a comma or period at the end of inline math, which belongs after it, and punctuation right after display math, which belongs inside it (ChkTeX 40, lacheck).";
    MathOperator: "math-operator", Style, Warning, Safe,
        "Finds operators such as sin, log and max typed as plain letters in math, which LaTeX sets in italics as a product of variables (ChkTeX 35).";
    DisplayMathDollars: "display-math-dollars", Deprecated, Warning, Safe,
        r"Finds display math in $$ … $$, which is plain TeX and spaces equations inconsistently in LaTeX; \[ … \] is LaTeX's (ChkTeX 45, l2tabu).";
    DeprecatedFontCommand: "deprecated-font-command", Deprecated, Warning, Mixed,
        r"Finds the LaTeX 2.09 font switches \bf, \it, \rm, \sf, \tt, \sl and \sc (l2tabu). {\bf text} becomes \textbf{text}, safely unless another font change is in or around the group; elsewhere the fix to \bfseries is unsafe, because the old switches reset the rest of the font.";
    Eqnarray: "eqnarray", Deprecated, Warning, None,
        "Finds the eqnarray environment, which spaces equations badly and can overprint equation numbers; align from amsmath replaces it (l2tabu).";
    ObsoletePackage: "obsolete-package", Deprecated, Warning, None,
        "Finds packages that have been replaced, such as epsfig, subfigure, a4wide and times (l2tabu).";
    NumberRangeDash: "number-range-dash", Pedantic, Off, Unsafe,
        "Finds number ranges such as 10-20 written with a hyphen instead of an en dash, -- (ChkTeX 8). Off by default: a hyphen between numbers is sometimes right.";
    SpacedEmDash: "spaced-em-dash", Pedantic, Off, Unsafe,
        "Finds an em dash with spaces around it, as in “word --- word” (ChkTeX 8). Off by default: whether em dashes are spaced is house style.";
    WordEnDash: "word-en-dash", Pedantic, Off, None,
        "Finds an en dash between two words, as in “star--shots”, where a hyphen joins compound words (ChkTeX 8). Off by default: pairs of names such as Cauchy--Schwarz take an en dash.";
    ScriptLetters: "script-letters", Pedantic, Off, Unsafe,
        "Finds ^ or _ followed by several letters without braces, such as x_ij, where only the first letter is raised or lowered (ChkTeX 25). Off by default: A^TB means A^T B.";
    DelimiterScript: "delimiter-script", Pedantic, Off, None,
        "Finds a superscript or subscript on a closing parenthesis or bracket, as in (a+b)^2, which ChkTeX suggests bracing as {(a+b)}^2 (ChkTeX 3). Off by default: both forms are common.";
    MultipleSpaces: "multiple-spaces", Pedantic, Off, Safe,
        "Finds several spaces in a row in text, which print as one (ChkTeX 30). Off by default: they're often there to align the source.";
    ParenthesisSpacing: "parenthesis-spacing", Pedantic, Off, Safe,
        "Finds a parenthesis without a space outside it, as in word(note), or with one inside it, as in ( note ) (ChkTeX 36, 37). Off by default: word(s) and f(x) are fine.";
    QuotePunctuation: "quote-punctuation", Pedantic, Off, Unsafe,
        "Finds a period or comma inside closing quotes, as in ``word.'', where logical style puts it after them (ChkTeX 38). Off by default: American style puts it inside.";
    InlineMathDollars: "inline-math-dollars", Pedantic, Off, Safe,
        r"Finds inline math in $ … $, which LaTeX also writes \( … \) (ChkTeX 46). Off by default: $ is the common form.";
    TexPrimitive: "tex-primitive", Pedantic, Off, None,
        r"Finds TeX primitives such as \vskip, \advance and \expandafter in the document, where LaTeX has its own commands (ChkTeX 41, lacheck). Off by default: they're common and often needed.";
}

impl Rule {
    pub fn meta(self) -> &'static RuleMeta {
        &RULES[self as usize]
    }

    pub fn code(self) -> &'static str {
        self.meta().code
    }

    /// The rule with this code, found by binary search: each diagnostic and
    /// each configured level looks its rule up.
    pub fn from_code(code: &str) -> Option<Self> {
        BY_CODE
            .binary_search_by(|&index| RULES[index as usize].code.cmp(code))
            .ok()
            .map(|found| Self::ALL[BY_CODE[found] as usize])
    }
}

/// Indexes into `RULES`, in the order of their codes.
const BY_CODE: [u8; RULES.len()] = {
    let mut order = [0u8; RULES.len()];
    let mut index = 0;
    while index < RULES.len() {
        order[index] = index as u8;
        index += 1;
    }
    // Insertion sort, since a const block can't call `sort`.
    let mut sorted = 1;
    while sorted < order.len() {
        let mut at = sorted;
        while at > 0
            && before(
                RULES[order[at] as usize].code,
                RULES[order[at - 1] as usize].code,
            )
        {
            let swapped = order[at];
            order[at] = order[at - 1];
            order[at - 1] = swapped;
            at -= 1;
        }
        sorted += 1;
    }
    order
};

/// Whether `a` sorts before `b`, as `str::cmp` orders them.
const fn before(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut index = 0;
    while index < a.len() && index < b.len() {
        if a[index] != b[index] {
            return a[index] < b[index];
        }
        index += 1;
    }
    a.len() < b.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_code_finds_its_rule() {
        for (index, meta) in RULES.iter().enumerate() {
            assert_eq!(Rule::from_code(meta.code), Some(Rule::ALL[index]));
        }
        assert_eq!(Rule::from_code(""), None);
        assert_eq!(Rule::from_code("ellipsis-"), None);
        assert_eq!(Rule::from_code("zzz"), None);
    }
}
