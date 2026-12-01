//! Macro signatures: what each required argument of a macro holds.

use std::collections::HashMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Kind {
    Prose = 0,
    Key = 1,
    Name = 2,
    Path = 3,
    Url = 4,
    Value = 5,
    Options = 6,
    Code = 7,
    Meta = 8,
    /// A kind the caller named that this version doesn't know; like every
    /// kind but `prose`, its argument is skipped.
    Other = 9,
}

impl Kind {
    pub fn from_code(code: u16) -> Kind {
        match code {
            0 => Kind::Prose,
            1 => Kind::Key,
            2 => Kind::Name,
            3 => Kind::Path,
            4 => Kind::Url,
            5 => Kind::Value,
            6 => Kind::Options,
            7 => Kind::Code,
            8 => Kind::Meta,
            _ => Kind::Other,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Signature {
    pub arguments: Vec<Kind>,
    /// Applies only in check mode.
    pub check_only: bool,
}

use Kind::*;

const GLOSSARY: [&str; 16] = [
    "gls", "Gls", "GLS", "glspl", "Glspl", "glsentrytext", "acrshort", "acrlong", "acrfull", "ac",
    "Ac", "acs", "acl", "acf", "acp", "Acp",
];

/// The built-in signatures, in the same order as `macroSignatures` in
/// `src/macros.ts`; a test keeps the two equal.
pub fn builtin() -> Vec<(&'static str, Signature)> {
    let a = |kinds: &[Kind]| Signature { arguments: kinds.to_vec(), check_only: false };
    let c = |kinds: &[Kind]| Signature { arguments: kinds.to_vec(), check_only: true };
    let mut list = vec![
        // Cross-references and labels.
        ("label", a(&[Key])),
        ("ref", a(&[Key])),
        ("eqref", a(&[Key])),
        ("pageref", a(&[Key])),
        ("autoref", a(&[Key])),
        ("cref", a(&[Key])),
        ("Cref", a(&[Key])),
        ("nameref", a(&[Key])),
        ("bibitem", a(&[Key])),
        ("hyperref", c(&[Prose])),
        ("crefrange", c(&[Key, Key])),
        ("Crefrange", c(&[Key, Key])),
        // Packages, classes and files.
        ("usepackage", a(&[Name])),
        ("RequirePackage", a(&[Name])),
        ("documentclass", a(&[Name])),
        ("includegraphics", a(&[Path])),
        ("bibliography", a(&[Path])),
        ("bibliographystyle", a(&[Name])),
        ("addbibresource", a(&[Path])),
        ("graphicspath", a(&[Path])),
        ("input", a(&[Path])),
        ("include", a(&[Path])),
        ("subfile", a(&[Path])),
        ("includeonly", a(&[Path])),
        ("inputminted", c(&[Name, Path])),
        ("lstinputlisting", c(&[Path])),
        ("includepdf", c(&[Path])),
        ("includesvg", c(&[Path])),
        ("import", c(&[Path, Path])),
        ("subimport", c(&[Path, Path])),
        ("usetikzlibrary", c(&[Name])),
        // Links.
        ("url", a(&[Url])),
        ("href", a(&[Url, Prose])),
        // Lengths, counters and layout.
        ("hspace", a(&[Value])),
        ("vspace", a(&[Value])),
        ("setlength", a(&[Name, Value])),
        ("addtolength", a(&[Name, Value])),
        ("setcounter", a(&[Name, Value])),
        ("addtocounter", a(&[Name, Value])),
        ("pagestyle", a(&[Name])),
        ("thispagestyle", a(&[Name])),
        ("pagenumbering", a(&[Name])),
        ("numberwithin", a(&[Name, Name])),
        ("rule", a(&[Value, Value])),
        ("raisebox", a(&[Value, Prose])),
        ("multicolumn", a(&[Value, Value, Prose])),
        ("multirow", a(&[Value, Value, Prose])),
        ("cline", a(&[Value])),
        ("fontsize", c(&[Value, Value])),
        // Colors.
        ("color", a(&[Name])),
        ("textcolor", a(&[Name, Prose])),
        ("colorbox", a(&[Name, Prose])),
        ("definecolor", a(&[Name, Name, Value])),
        ("cellcolor", c(&[Name])),
        ("rowcolor", c(&[Name])),
        // Settings.
        ("hypersetup", a(&[Options])),
        ("geometry", a(&[Options])),
        ("tikzset", c(&[Options])),
        ("pgfplotsset", c(&[Options])),
        ("lstset", c(&[Options])),
        ("sisetup", c(&[Options])),
        ("captionsetup", c(&[Options])),
        ("setlist", c(&[Options])),
        // Definitions.
        ("newcommand", a(&[Name, Code])),
        ("renewcommand", a(&[Name, Code])),
        ("providecommand", a(&[Name, Code])),
        ("DeclareMathOperator", a(&[Name, Code])),
        ("newenvironment", a(&[Name, Code, Code])),
        ("renewenvironment", a(&[Name, Code, Code])),
        ("newtheorem", a(&[Name, Meta])),
        // Title page.
        ("author", a(&[Meta])),
        ("date", a(&[Meta])),
        ("thanks", a(&[Meta])),
        // Units (siunitx).
        ("SI", c(&[Value, Value])),
        ("qty", c(&[Value, Value])),
        ("si", c(&[Value])),
        ("unit", c(&[Value])),
        ("num", c(&[Value])),
        // Glossaries and acronyms.
        ("newacronym", c(&[Key, Meta, Prose])),
        ("newglossaryentry", c(&[Key, Options])),
    ];
    list.extend(GLOSSARY.iter().map(|&name| (name, c(&[Key]))));
    list
}

/// The signatures that apply in one mode, keyed by macro name as UTF-16.
#[derive(Clone, Debug, Default)]
pub struct Signatures {
    map: HashMap<Vec<u16>, Vec<Kind>>,
}

impl Signatures {
    /// Built-in signatures then `extra` ones, which win; signatures for check
    /// mode only are left out (and remove a built-in one) in count mode.
    pub fn new(check: bool, extra: &[(Vec<u16>, Signature)]) -> Signatures {
        let mut map = HashMap::new();
        let builtin = builtin()
            .into_iter()
            .map(|(name, signature)| (name.encode_utf16().collect::<Vec<_>>(), signature));
        for (name, signature) in builtin.chain(extra.iter().cloned()) {
            if check || !signature.check_only {
                map.insert(name, signature.arguments);
            } else {
                map.remove(&name);
            }
        }
        Signatures { map }
    }

    #[inline]
    pub fn get(&self, name: &[u16]) -> Option<&[Kind]> {
        self.map.get(name).map(Vec::as_slice)
    }
}
