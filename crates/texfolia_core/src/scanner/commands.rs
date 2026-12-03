//! What the lint rules know about each command, looked up once per command
//! in a table built at compile time.

use super::lint::Owner;

pub(crate) const SPACE_EATER: u32 = 1 << 0;
pub(crate) const FOOTNOTE: u32 = 1 << 1;
pub(crate) const LABEL: u32 = 1 << 2;
/// A font declaration such as \bfseries, which changes the font up to the
/// end of the group.
pub(crate) const DECLARATION: u32 = 1 << 3;
/// A LaTeX 2.09 font switch such as \bf.
pub(crate) const OLD_FONT: u32 = 1 << 4;
pub(crate) const ITALIC: u32 = 1 << 5;
pub(crate) const TOGGLE: u32 = 1 << 6;
pub(crate) const UPRIGHT: u32 = 1 << 7;
pub(crate) const MATH_ONLY: u32 = 1 << 8;
/// Math-only and a symbol on its own, so `$\cmd$` fixes it.
pub(crate) const MATH_SYMBOL: u32 = 1 << 9;
/// A text accent written as a control word, such as \u.
pub(crate) const TEXT_ACCENT: u32 = 1 << 10;
pub(crate) const PRIMITIVE: u32 = 1 << 11;
pub(crate) const TEXT_ONLY: u32 = 1 << 12;
/// Starts a new paragraph or item, as \par and \item do.
pub(crate) const PARAGRAPH: u32 = 1 << 13;
/// A math accent that keeps the dot of an i or j.
pub(crate) const MATH_ACCENT: u32 = 1 << 14;
/// Takes a delimiter, as \left does.
pub(crate) const DELIMITER: u32 = 1 << 15;
/// \makeatletter, \frenchspacing and the like.
pub(crate) const SWITCH: u32 = 1 << 16;
pub(crate) const PACKAGE: u32 = 1 << 17;
/// A binary operator or relation, which \cdots sits between.
pub(crate) const BINARY: u32 = 1 << 18;
pub(crate) const DOTS: u32 = 1 << 19;
/// Spacing and sizing commands, which don't count as neighbors of dots.
pub(crate) const SPACING: u32 = 1 << 20;
/// Its arguments are only counted in math.
pub(crate) const MATH_ARGUMENTS: u32 = 1 << 21;
/// Takes an optional argument before the others.
pub(crate) const OPTIONAL: u32 = 1 << 22;
/// Defines a macro: \newcommand, \def and the like.
pub(crate) const DEFINE: u32 = 1 << 23;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) struct Info {
    pub flags: u32,
    /// How many arguments it needs.
    pub arguments: u8,
    /// What it does to the font shape of its argument.
    pub owner: Owner,
}

impl Info {
    pub const UNKNOWN: Self = Self {
        flags: 0,
        arguments: 0,
        owner: Owner::Opaque,
    };

    pub fn has(self, flag: u32) -> bool {
        self.flags & flag != 0
    }
}

struct Entry {
    name: &'static [u8],
    flags: u32,
    arguments: u8,
    owner: Owner,
}

const fn entry(name: &'static [u8], flags: u32, arguments: u8, owner: Owner) -> Entry {
    Entry {
        name,
        flags,
        arguments,
        owner,
    }
}

const fn flags(name: &'static [u8], flags: u32) -> Entry {
    entry(name, flags, 0, Owner::Opaque)
}

const MATH_SYMBOLS: u32 = MATH_ONLY | MATH_SYMBOL;
const BINARY_SYMBOL: u32 = MATH_SYMBOLS | BINARY;
const MATH_ONE: u32 = MATH_ONLY | MATH_ARGUMENTS;
const MATH_ACCENT_ONE: u32 = MATH_ONE | MATH_ACCENT;
const SECTION: u32 = TEXT_ONLY | PARAGRAPH | OPTIONAL;

use Owner::{Inherit, Opaque, Styled, StyledItalic, StyledToggle, StyledUpright, Upright};

const ENTRIES: &[Entry] = &[
    // Logos and other text macros that swallow the space after them.
    flags(b"LaTeX", SPACE_EATER),
    flags(b"LaTeXe", SPACE_EATER),
    flags(b"TeX", SPACE_EATER),
    flags(b"XeTeX", SPACE_EATER),
    flags(b"XeLaTeX", SPACE_EATER),
    flags(b"LuaTeX", SPACE_EATER),
    flags(b"LuaLaTeX", SPACE_EATER),
    flags(b"BibTeX", SPACE_EATER),
    flags(b"pdfTeX", SPACE_EATER),
    flags(b"pdfLaTeX", SPACE_EATER),
    flags(b"ConTeXt", SPACE_EATER),
    flags(b"today", SPACE_EATER),
    flags(b"ldots", SPACE_EATER | DOTS),
    flags(b"dots", SPACE_EATER),
    flags(b"textellipsis", SPACE_EATER),
    flags(b"copyright", SPACE_EATER),
    flags(b"textregistered", SPACE_EATER),
    flags(b"texttrademark", SPACE_EATER),
    // Notes and references.
    entry(b"footnote", FOOTNOTE | OPTIONAL, 1, Upright),
    flags(b"footnotemark", FOOTNOTE),
    entry(b"footnotetext", 0, 0, Upright),
    entry(b"label", LABEL, 1, Opaque),
    entry(b"index", LABEL, 0, Inherit),
    entry(b"ref", 0, 1, Opaque),
    entry(b"eqref", 0, 1, Opaque),
    entry(b"pageref", 0, 1, Opaque),
    entry(b"cref", 0, 1, Opaque),
    entry(b"Cref", 0, 1, Opaque),
    entry(b"autoref", 0, 1, Opaque),
    entry(b"url", 0, 1, Opaque),
    entry(b"href", 0, 2, Opaque),
    entry(b"cite", OPTIONAL, 1, Opaque),
    entry(b"citep", OPTIONAL, 1, Opaque),
    entry(b"citet", OPTIONAL, 1, Opaque),
    entry(b"includegraphics", OPTIONAL, 1, Opaque),
    entry(b"caption", OPTIONAL, 1, Upright),
    entry(b"captionof", 0, 0, Upright),
    // Font declarations and the old switches.
    flags(b"bfseries", DECLARATION),
    flags(b"mdseries", DECLARATION),
    flags(b"itshape", DECLARATION | ITALIC),
    flags(b"slshape", DECLARATION | ITALIC),
    flags(b"scshape", DECLARATION | UPRIGHT),
    flags(b"upshape", DECLARATION | UPRIGHT),
    flags(b"rmfamily", DECLARATION),
    flags(b"sffamily", DECLARATION),
    flags(b"ttfamily", DECLARATION),
    flags(b"normalfont", DECLARATION | UPRIGHT),
    flags(b"em", DECLARATION | TOGGLE),
    flags(b"bf", DECLARATION | OLD_FONT | UPRIGHT),
    flags(b"it", DECLARATION | OLD_FONT | ITALIC),
    flags(b"rm", DECLARATION | OLD_FONT | UPRIGHT),
    flags(b"sf", DECLARATION | OLD_FONT | UPRIGHT),
    flags(b"tt", DECLARATION | OLD_FONT | UPRIGHT),
    flags(b"sl", DECLARATION | OLD_FONT | ITALIC),
    flags(b"sc", DECLARATION | OLD_FONT | UPRIGHT),
    // Commands that style their argument.
    entry(b"textbf", 0, 1, Styled),
    entry(b"textmd", 0, 1, Styled),
    entry(b"textrm", 0, 1, Styled),
    entry(b"textsf", 0, 1, Styled),
    entry(b"texttt", 0, 1, Styled),
    entry(b"textit", 0, 1, StyledItalic),
    entry(b"textsl", 0, 1, StyledItalic),
    entry(b"emph", 0, 1, StyledToggle),
    entry(b"textup", 0, 1, StyledUpright),
    entry(b"textsc", 0, 1, StyledUpright),
    entry(b"textnormal", 0, 1, StyledUpright),
    // Sectioning and other commands whose argument is set upright.
    entry(b"part", SECTION, 1, Upright),
    entry(b"chapter", SECTION, 1, Upright),
    entry(b"section", SECTION, 1, Upright),
    entry(b"subsection", SECTION, 1, Upright),
    entry(b"subsubsection", SECTION, 1, Upright),
    entry(b"paragraph", SECTION, 1, Upright),
    entry(b"subparagraph", SECTION, 1, Upright),
    entry(b"item", TEXT_ONLY | PARAGRAPH, 0, Upright),
    flags(b"par", PARAGRAPH),
    entry(b"maketitle", TEXT_ONLY, 0, Inherit),
    flags(b"tableofcontents", TEXT_ONLY),
    entry(b"title", 0, 0, Upright),
    entry(b"author", 0, 0, Upright),
    entry(b"date", 0, 0, Upright),
    entry(b"thanks", 0, 0, Upright),
    entry(b"marginpar", 0, 0, Upright),
    entry(b"textsuperscript", 0, 0, Upright),
    entry(b"textsubscript", 0, 0, Upright),
    // Commands whose argument keeps the surrounding font.
    entry(b"mbox", 0, 1, Inherit),
    entry(b"fbox", 0, 1, Inherit),
    entry(b"underline", 0, 1, Inherit),
    entry(b"text", 0, 1, Inherit),
    entry(b"textcolor", OPTIONAL, 2, Inherit),
    entry(b"makebox", 0, 0, Inherit),
    entry(b"framebox", 0, 0, Inherit),
    entry(b"parbox", 0, 0, Inherit),
    entry(b"uline", 0, 0, Inherit),
    entry(b"colorbox", 0, 0, Inherit),
    entry(b"fcolorbox", 0, 0, Inherit),
    entry(b"hyperref", 0, 0, Inherit),
    entry(b"hyperlink", 0, 0, Inherit),
    entry(b"hypertarget", 0, 0, Inherit),
    entry(b"glossary", 0, 0, Inherit),
    entry(b"centerline", 0, 0, Inherit),
    entry(b"raisebox", 0, 0, Inherit),
    entry(b"phantom", 0, 0, Inherit),
    entry(b"hphantom", 0, 0, Inherit),
    entry(b"vphantom", 0, 0, Inherit),
    entry(b"smash", 0, 0, Inherit),
    entry(b"intertext", 0, 0, Inherit),
    entry(b"shortintertext", 0, 0, Inherit),
    entry(b"enquote", 0, 0, Inherit),
    entry(b"foreignlanguage", 0, 0, Inherit),
    entry(b"selectlanguage", 0, 0, Inherit),
    entry(b"MakeUppercase", 0, 0, Inherit),
    entry(b"MakeLowercase", 0, 0, Inherit),
    entry(b"MakeTextUppercase", 0, 0, Inherit),
    entry(b"MakeTextLowercase", 0, 0, Inherit),
    entry(b"noindent", 0, 0, Inherit),
    entry(b"hfill", 0, 0, Inherit),
    entry(b"newline", 0, 0, Inherit),
    entry(b"linebreak", 0, 0, Inherit),
    entry(b"pagebreak", 0, 0, Inherit),
    entry(b"newpage", 0, 0, Inherit),
    entry(b"clearpage", 0, 0, Inherit),
    entry(b"centering", 0, 0, Inherit),
    entry(b"vspace", 0, 0, Inherit),
    entry(b"hspace", 0, 0, Inherit),
    entry(b"small", 0, 0, Inherit),
    entry(b"footnotesize", 0, 0, Inherit),
    entry(b"scriptsize", 0, 0, Inherit),
    entry(b"tiny", 0, 0, Inherit),
    entry(b"large", 0, 0, Inherit),
    entry(b"Large", 0, 0, Inherit),
    entry(b"LARGE", 0, 0, Inherit),
    entry(b"huge", 0, 0, Inherit),
    entry(b"Huge", 0, 0, Inherit),
    entry(b"normalsize", 0, 0, Inherit),
    // Math: Greek letters.
    flags(b"alpha", MATH_SYMBOLS),
    flags(b"beta", MATH_SYMBOLS),
    flags(b"gamma", MATH_SYMBOLS),
    flags(b"delta", MATH_SYMBOLS),
    flags(b"epsilon", MATH_SYMBOLS),
    flags(b"varepsilon", MATH_SYMBOLS),
    flags(b"zeta", MATH_SYMBOLS),
    flags(b"eta", MATH_SYMBOLS),
    flags(b"theta", MATH_SYMBOLS),
    flags(b"vartheta", MATH_SYMBOLS),
    flags(b"iota", MATH_SYMBOLS),
    flags(b"kappa", MATH_SYMBOLS),
    flags(b"lambda", MATH_SYMBOLS),
    flags(b"mu", MATH_SYMBOLS),
    flags(b"nu", MATH_SYMBOLS),
    flags(b"xi", MATH_SYMBOLS),
    flags(b"pi", MATH_SYMBOLS),
    flags(b"varpi", MATH_SYMBOLS),
    flags(b"rho", MATH_SYMBOLS),
    flags(b"varrho", MATH_SYMBOLS),
    flags(b"sigma", MATH_SYMBOLS),
    flags(b"varsigma", MATH_SYMBOLS),
    flags(b"tau", MATH_SYMBOLS),
    flags(b"upsilon", MATH_SYMBOLS),
    flags(b"phi", MATH_SYMBOLS),
    flags(b"varphi", MATH_SYMBOLS),
    flags(b"chi", MATH_SYMBOLS),
    flags(b"psi", MATH_SYMBOLS),
    flags(b"omega", MATH_SYMBOLS),
    flags(b"Gamma", MATH_SYMBOLS),
    flags(b"Delta", MATH_SYMBOLS),
    flags(b"Theta", MATH_SYMBOLS),
    flags(b"Lambda", MATH_SYMBOLS),
    flags(b"Xi", MATH_SYMBOLS),
    flags(b"Pi", MATH_SYMBOLS),
    flags(b"Sigma", MATH_SYMBOLS),
    flags(b"Upsilon", MATH_SYMBOLS),
    flags(b"Phi", MATH_SYMBOLS),
    flags(b"Psi", MATH_SYMBOLS),
    flags(b"Omega", MATH_SYMBOLS),
    // Math: symbols, operators and relations.
    flags(b"sum", MATH_SYMBOLS),
    flags(b"prod", MATH_SYMBOLS),
    flags(b"int", MATH_SYMBOLS),
    flags(b"iint", MATH_SYMBOLS),
    flags(b"oint", MATH_SYMBOLS),
    flags(b"infty", MATH_SYMBOLS),
    flags(b"partial", MATH_SYMBOLS),
    flags(b"nabla", MATH_SYMBOLS),
    flags(b"leq", BINARY_SYMBOL),
    flags(b"geq", BINARY_SYMBOL),
    flags(b"le", BINARY),
    flags(b"ge", BINARY),
    flags(b"neq", BINARY_SYMBOL),
    flags(b"approx", BINARY_SYMBOL),
    flags(b"equiv", BINARY_SYMBOL),
    flags(b"simeq", MATH_SYMBOLS),
    flags(b"cong", MATH_SYMBOLS),
    flags(b"propto", MATH_SYMBOLS),
    flags(b"cdot", BINARY_SYMBOL),
    flags(b"cdots", MATH_SYMBOLS | DOTS),
    flags(b"times", BINARY_SYMBOL),
    flags(b"div", BINARY_SYMBOL),
    flags(b"pm", BINARY_SYMBOL),
    flags(b"mp", BINARY_SYMBOL),
    flags(b"oplus", BINARY_SYMBOL),
    flags(b"otimes", BINARY_SYMBOL),
    flags(b"cup", MATH_SYMBOLS),
    flags(b"cap", MATH_SYMBOLS),
    flags(b"subset", MATH_SYMBOLS),
    flags(b"subseteq", MATH_SYMBOLS),
    flags(b"supset", MATH_SYMBOLS),
    flags(b"supseteq", MATH_SYMBOLS),
    flags(b"notin", MATH_SYMBOLS),
    flags(b"forall", MATH_SYMBOLS),
    flags(b"exists", MATH_SYMBOLS),
    flags(b"emptyset", MATH_SYMBOLS),
    flags(b"varnothing", MATH_SYMBOLS),
    flags(b"rightarrow", MATH_SYMBOLS),
    flags(b"leftarrow", MATH_SYMBOLS),
    flags(b"Rightarrow", MATH_SYMBOLS),
    flags(b"Leftarrow", MATH_SYMBOLS),
    flags(b"leftrightarrow", MATH_SYMBOLS),
    flags(b"Leftrightarrow", MATH_SYMBOLS),
    flags(b"mapsto", MATH_SYMBOLS),
    flags(b"implies", MATH_SYMBOLS),
    flags(b"iff", MATH_SYMBOLS),
    flags(b"langle", MATH_SYMBOLS),
    flags(b"rangle", MATH_SYMBOLS),
    flags(b"lfloor", MATH_SYMBOLS),
    flags(b"rfloor", MATH_SYMBOLS),
    flags(b"lceil", MATH_SYMBOLS),
    flags(b"rceil", MATH_SYMBOLS),
    flags(b"sin", MATH_SYMBOLS),
    flags(b"cos", MATH_SYMBOLS),
    flags(b"tan", MATH_SYMBOLS),
    flags(b"log", MATH_SYMBOLS),
    flags(b"ln", MATH_SYMBOLS),
    flags(b"exp", MATH_SYMBOLS),
    flags(b"lim", MATH_SYMBOLS),
    flags(b"limsup", MATH_SYMBOLS),
    flags(b"liminf", MATH_SYMBOLS),
    flags(b"min", MATH_SYMBOLS),
    flags(b"max", MATH_SYMBOLS),
    flags(b"sup", MATH_SYMBOLS),
    flags(b"inf", MATH_SYMBOLS),
    flags(b"det", MATH_SYMBOLS),
    flags(b"ell", MATH_SYMBOLS),
    flags(b"hbar", MATH_SYMBOLS),
    flags(b"wedge", MATH_SYMBOLS),
    flags(b"vee", MATH_SYMBOLS),
    flags(b"circ", MATH_SYMBOLS),
    flags(b"mid", MATH_SYMBOLS),
    flags(b"perp", MATH_SYMBOLS),
    flags(b"parallel", MATH_SYMBOLS),
    flags(b"sim", MATH_SYMBOLS),
    flags(b"ll", MATH_SYMBOLS),
    flags(b"gg", MATH_SYMBOLS),
    flags(b"prec", MATH_SYMBOLS),
    flags(b"succ", MATH_SYMBOLS),
    flags(b"preceq", MATH_SYMBOLS),
    flags(b"succeq", MATH_SYMBOLS),
    flags(b"vdash", MATH_SYMBOLS),
    flags(b"models", MATH_SYMBOLS),
    flags(b"top", MATH_SYMBOLS),
    flags(b"bot", MATH_SYMBOLS),
    // Math: commands with arguments.
    entry(b"frac", MATH_ONLY, 2, Opaque),
    entry(b"dfrac", MATH_ONLY, 2, Opaque),
    entry(b"tfrac", MATH_ONLY, 2, Opaque),
    entry(b"cfrac", OPTIONAL, 2, Opaque),
    entry(b"binom", MATH_ONLY, 2, Opaque),
    entry(b"dbinom", 0, 2, Opaque),
    entry(b"tbinom", 0, 2, Opaque),
    entry(b"stackrel", 0, 2, Opaque),
    entry(b"overset", 0, 2, Opaque),
    entry(b"underset", 0, 2, Opaque),
    entry(b"sqrt", MATH_ONLY | OPTIONAL, 1, Opaque),
    entry(b"xrightarrow", OPTIONAL, 1, Opaque),
    entry(b"xleftarrow", OPTIONAL, 1, Opaque),
    entry(b"hat", MATH_ACCENT_ONE, 1, Opaque),
    entry(b"check", MATH_ACCENT | MATH_ARGUMENTS, 1, Opaque),
    entry(b"breve", MATH_ACCENT | MATH_ARGUMENTS, 1, Opaque),
    entry(b"acute", MATH_ACCENT | MATH_ARGUMENTS, 1, Opaque),
    entry(b"grave", MATH_ACCENT | MATH_ARGUMENTS, 1, Opaque),
    entry(b"tilde", MATH_ACCENT | MATH_ARGUMENTS, 1, Opaque),
    entry(b"bar", MATH_ACCENT | MATH_ARGUMENTS, 1, Opaque),
    entry(b"vec", MATH_ACCENT_ONE, 1, Opaque),
    entry(b"dot", MATH_ACCENT | MATH_ARGUMENTS, 1, Opaque),
    entry(b"ddot", MATH_ACCENT | MATH_ARGUMENTS, 1, Opaque),
    entry(b"dddot", MATH_ARGUMENTS, 1, Opaque),
    entry(b"widehat", MATH_ACCENT_ONE, 1, Opaque),
    entry(b"widetilde", MATH_ACCENT_ONE, 1, Opaque),
    entry(b"overline", MATH_ONE, 1, Opaque),
    entry(b"overbrace", MATH_ONE, 1, Opaque),
    entry(b"underbrace", MATH_ONE, 1, Opaque),
    entry(b"overrightarrow", MATH_ARGUMENTS, 1, Opaque),
    entry(b"overleftarrow", MATH_ARGUMENTS, 1, Opaque),
    entry(b"mathring", MATH_ARGUMENTS, 1, Opaque),
    entry(b"mathrm", MATH_ONE, 1, Opaque),
    entry(b"mathit", MATH_ONE, 1, Opaque),
    entry(b"mathbf", MATH_ONE, 1, Opaque),
    entry(b"mathsf", MATH_ARGUMENTS, 1, Opaque),
    entry(b"mathtt", MATH_ARGUMENTS, 1, Opaque),
    entry(b"mathcal", MATH_ONE, 1, Opaque),
    entry(b"mathbb", MATH_ONE, 1, Opaque),
    entry(b"mathfrak", MATH_ONE, 1, Opaque),
    entry(b"mathscr", MATH_ONE, 1, Opaque),
    entry(b"boldsymbol", MATH_ONE, 1, Opaque),
    entry(b"operatorname", MATH_ONE, 1, Opaque),
    entry(b"substack", MATH_ARGUMENTS, 1, Opaque),
    entry(b"pmod", MATH_ARGUMENTS, 1, Opaque),
    flags(b"mathbin", MATH_ONLY),
    flags(b"mathrel", MATH_ONLY),
    flags(b"mathop", MATH_ONLY),
    // Math: delimiters and spacing.
    flags(b"left", MATH_ONLY | DELIMITER | SPACING),
    flags(b"right", MATH_ONLY | DELIMITER | SPACING),
    flags(b"middle", DELIMITER),
    flags(b"big", DELIMITER | SPACING),
    flags(b"Big", DELIMITER | SPACING),
    flags(b"bigg", DELIMITER),
    flags(b"Bigg", DELIMITER),
    flags(b"bigl", DELIMITER | SPACING),
    flags(b"bigr", DELIMITER | SPACING),
    flags(b"Bigl", DELIMITER | SPACING),
    flags(b"Bigr", DELIMITER | SPACING),
    flags(b"biggl", DELIMITER),
    flags(b"biggr", DELIMITER),
    flags(b"Biggl", DELIMITER),
    flags(b"Biggr", DELIMITER),
    flags(b"quad", SPACING),
    flags(b"qquad", SPACING),
    // Text accents written as control words.
    flags(b"u", TEXT_ACCENT),
    flags(b"v", TEXT_ACCENT),
    flags(b"H", TEXT_ACCENT),
    flags(b"t", TEXT_ACCENT),
    flags(b"r", TEXT_ACCENT),
    // TeX primitives that LaTeX has commands for.
    flags(b"above", PRIMITIVE),
    flags(b"advance", PRIMITIVE),
    flags(b"catcode", PRIMITIVE),
    flags(b"chardef", PRIMITIVE),
    flags(b"closein", PRIMITIVE),
    flags(b"closeout", PRIMITIVE),
    flags(b"copy", PRIMITIVE),
    flags(b"count", PRIMITIVE),
    flags(b"countdef", PRIMITIVE),
    flags(b"cr", PRIMITIVE),
    flags(b"crcr", PRIMITIVE),
    flags(b"csname", PRIMITIVE),
    flags(b"delcode", PRIMITIVE),
    flags(b"dimendef", PRIMITIVE),
    flags(b"dimen", PRIMITIVE),
    flags(b"divide", PRIMITIVE),
    flags(b"expandafter", PRIMITIVE),
    flags(b"font", PRIMITIVE),
    flags(b"hskip", PRIMITIVE),
    flags(b"vskip", PRIMITIVE),
    flags(b"openout", PRIMITIVE),
    // Catcode and spacing switches, and packages.
    flags(b"makeatletter", SWITCH),
    flags(b"makeatother", SWITCH),
    flags(b"frenchspacing", SWITCH),
    flags(b"nonfrenchspacing", SWITCH),
    flags(b"ExplSyntaxOn", SWITCH),
    flags(b"usepackage", PACKAGE),
    flags(b"newcommand", DEFINE),
    flags(b"renewcommand", DEFINE),
    flags(b"providecommand", DEFINE),
    flags(b"DeclareRobustCommand", DEFINE),
    flags(b"def", DEFINE),
    flags(b"gdef", DEFINE),
    flags(b"edef", DEFINE),
    flags(b"xdef", DEFINE),
    flags(b"RequirePackage", PACKAGE),
];

const SIZE: usize = 1024;

const fn hash(name: &[u8]) -> usize {
    // FNV-1a.
    let mut hash: u32 = 0x811c_9dc5;
    let mut index = 0;
    while index < name.len() {
        hash ^= name[index] as u32;
        hash = hash.wrapping_mul(0x0100_0193);
        index += 1;
    }
    hash as usize % SIZE
}

const fn same(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut index = 0;
    while index < a.len() {
        if a[index] != b[index] {
            return false;
        }
        index += 1;
    }
    true
}

/// Open addressing: each name sits at its hash or after it, wrapping around.
const fn build() -> [u16; SIZE] {
    let mut table = [u16::MAX; SIZE];
    let mut entry = 0;
    while entry < ENTRIES.len() {
        let mut slot = hash(ENTRIES[entry].name);
        while table[slot] != u16::MAX {
            if same(ENTRIES[table[slot] as usize].name, ENTRIES[entry].name) {
                panic!("a command is in the table twice");
            }
            slot = (slot + 1) % SIZE;
        }
        table[slot] = entry as u16;
        entry += 1;
    }
    table
}

static TABLE: [u16; SIZE] = build();

/// What the rules know about a command, by its name without the backslash.
pub(crate) fn info(name: &[u8]) -> Info {
    let mut slot = hash(name);
    loop {
        let entry = TABLE[slot];
        if entry == u16::MAX {
            return Info::UNKNOWN;
        }
        let entry = &ENTRIES[usize::from(entry)];
        if entry.name == name {
            return Info {
                flags: entry.flags,
                arguments: entry.arguments,
                owner: entry.owner,
            };
        }
        slot = (slot + 1) % SIZE;
    }
}
