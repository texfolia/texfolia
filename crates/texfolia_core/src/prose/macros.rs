//! What macros do to the prose around them.

use super::Read::{self, Prose, Skip};

/// How to read the arguments of a macro whose arguments aren't all prose.
/// Sections, captions, titles, citations, includes and definitions with `\def`
/// are the walker's own.
pub(super) fn arguments(name: &[u8], check: bool) -> Option<&'static [Read]> {
    Some(match name {
        // Keys, names, files, links and lengths.
        b"label" | b"ref" | b"eqref" | b"pageref" | b"autoref" | b"cref" | b"Cref"
        | b"nameref" | b"bibitem" | b"usepackage" | b"RequirePackage" | b"documentclass"
        | b"includegraphics" | b"bibliography" | b"bibliographystyle" | b"addbibresource"
        | b"graphicspath" | b"includeonly" | b"url" | b"hspace" | b"vspace" | b"pagestyle"
        | b"thispagestyle" | b"pagenumbering" | b"cline" | b"color" | b"nocite"
        // Settings.
        | b"hypersetup" | b"geometry"
        // Typeset text about the document, which texcount leaves out.
        | b"author" | b"date" | b"thanks" => &[Skip],
        b"setlength" | b"addtolength" | b"setcounter" | b"addtocounter" | b"numberwithin"
        | b"rule" | b"newcommand" | b"renewcommand" | b"providecommand"
        | b"DeclareMathOperator" | b"newtheorem" => &[Skip, Skip],
        b"definecolor" | b"newenvironment" | b"renewenvironment" => &[Skip, Skip, Skip],
        b"href" | b"raisebox" | b"textcolor" | b"colorbox" => &[Skip, Prose],
        b"multicolumn" | b"multirow" => &[Skip, Skip, Prose],
        // texcount counts these as words, so only checking skips them.
        _ if !check => return None,
        b"hyperref" => &[Prose],
        b"Autoref" | b"cpageref" | b"Cpageref" | b"vref" | b"Vref" | b"labelcref" | b"Nameref"
        | b"lstinputlisting" | b"includepdf" | b"includesvg" | b"usetikzlibrary"
        | b"cellcolor" | b"rowcolor" | b"tikzset" | b"pgfplotsset" | b"lstset" | b"sisetup"
        | b"captionsetup" | b"setlist" | b"si" | b"unit" | b"num" | b"gls" | b"Gls" | b"GLS"
        | b"glspl" | b"Glspl" | b"glsentrytext" | b"acrshort" | b"acrlong" | b"acrfull" | b"ac"
        | b"Ac" | b"acs" | b"acl" | b"acf" | b"acp" | b"Acp" => &[Skip],
        b"crefrange" | b"Crefrange" | b"inputminted" | b"import" | b"subimport" | b"fontsize"
        | b"SI" | b"qty" | b"newglossaryentry" => &[Skip, Skip],
        b"newacronym" => &[Skip, Skip, Prose],
        _ => return None,
    })
}

pub(super) struct Environment {
    pub arguments: &'static [Read],
    /// Like texcount, floats and tables aren't counted, but the captions and
    /// footnotes in them are.
    pub uncounted: bool,
}

pub(super) fn environment(name: &[u8]) -> Environment {
    let base = name.strip_suffix(b"*").unwrap_or(name);
    let (arguments, uncounted): (&[Read], bool) = match base {
        b"minipage" | b"multicols" => (&[Skip], false),
        b"figure" | b"table" | b"sidewaysfigure" | b"sidewaystable" | b"tabu" => (&[], true),
        b"tabular" if name != base => (&[Skip, Skip], true),
        b"tabular" | b"longtable" | b"supertabular" | b"xtabular" => (&[Skip], true),
        b"tabularx" | b"tabulary" | b"wrapfigure" | b"wraptable" => (&[Skip, Skip], true),
        _ => (&[], false),
    };
    Environment {
        arguments,
        uncounted,
    }
}

/// Macros that typeset the number of something, which reads as `1`.
pub(super) fn is_reference(name: &[u8]) -> bool {
    matches!(
        name,
        b"ref"
            | b"eqref"
            | b"pageref"
            | b"autoref"
            | b"Autoref"
            | b"cref"
            | b"Cref"
            | b"cpageref"
            | b"Cpageref"
            | b"vref"
            | b"Vref"
            | b"labelcref"
            | b"nameref"
            | b"Nameref"
    )
}

/// Macros that typeset nothing in the text.
pub(super) fn is_invisible(name: &[u8]) -> bool {
    matches!(
        name,
        b"label"
            | b"index"
            | b"nocite"
            | b"glossary"
            | b"vspace"
            | b"hspace"
            | b"phantom"
            | b"hphantom"
            | b"vphantom"
            | b"addcontentsline"
            | b"addtocontents"
            | b"setcounter"
            | b"addtocounter"
            | b"setlength"
            | b"addtolength"
            | b"color"
            | b"pagecolor"
            | b"enlargethispage"
            | b"hypertarget"
            | b"pdfbookmark"
            | b"footnotemark"
            | b"markboth"
            | b"markright"
            | b"thispagestyle"
            | b"pagestyle"
            | b"includegraphics"
    )
}

pub(super) fn is_space(name: &[u8]) -> bool {
    matches!(
        name,
        b"quad"
            | b"qquad"
            | b"enspace"
            | b"enskip"
            | b"thinspace"
            | b"space"
            | b"newline"
            | b"linebreak"
            | b"nolinebreak"
            | b"break"
            | b"nobreakspace"
            | b"hfill"
            | b"hfil"
    )
}

/// What a macro without arguments typesets.
pub(super) fn text(name: &[u8]) -> Option<&'static str> {
    Some(match name {
        b"LaTeX" => "LaTeX",
        b"LaTeXe" => "LaTeX2e",
        b"TeX" => "TeX",
        b"BibTeX" => "BibTeX",
        b"XeTeX" => "XeTeX",
        b"XeLaTeX" => "XeLaTeX",
        b"LuaTeX" => "LuaTeX",
        b"LuaLaTeX" => "LuaLaTeX",
        b"pdfTeX" => "pdfTeX",
        b"pdfLaTeX" => "pdfLaTeX",
        b"dots" | b"ldots" | b"textellipsis" => "…",
        b"textendash" => "–",
        b"textemdash" => "—",
        b"S" | b"textsection" => "§",
        b"P" | b"textparagraph" => "¶",
        b"copyright" | b"textcopyright" => "©",
        b"textregistered" => "®",
        b"texttrademark" => "™",
        b"textdegree" => "°",
        b"textpercent" => "%",
        b"textasciitilde" => "~",
        b"textbackslash" => "\\",
        b"textbar" => "|",
        b"textless" => "<",
        b"textgreater" => ">",
        b"slash" => "/",
        b"today" => "1 January 2000",
        _ => return None,
    })
}
