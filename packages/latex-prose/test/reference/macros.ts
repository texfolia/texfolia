/**
 * What a macro argument holds.
 *
 * - `prose`: document text, which is extracted.
 * - `key`: a label, reference, citation or glossary key.
 * - `name`: the name of a package, class, style, color, counter, command or
 *   environment.
 * - `path`: a file path.
 * - `url`: a URL.
 * - `value`: a length, number, unit, column count or color specification.
 * - `options`: a `key=value` list.
 * - `code`: a definition or other TeX code.
 * - `meta`: typeset text about the document rather than its prose, such as
 *   authors, `\thanks`, theorem names and acronyms. texcount doesn't count it.
 */
export type ArgumentKind =
  | "prose"
  | "key"
  | "name"
  | "path"
  | "url"
  | "value"
  | "options"
  | "code"
  | "meta";

/**
 * A macro's arguments, the start of a macro signature database.
 *
 * `arguments` lists the required (`{...}`) arguments in order. Optional
 * (`[...]`) arguments of a listed macro are skipped. Arguments after the list
 * are read as prose, as for macros that aren't listed, so trailing `prose`
 * arguments can be left out.
 */
export type MacroSignature = {
  arguments: readonly ArgumentKind[];
  /**
   * `check` applies the signature only when checking prose. texcount counts
   * these arguments as words, so word counts keep counting them.
   */
  only?: "check";
};

const args = (...kinds: ArgumentKind[]): MacroSignature => ({
  arguments: kinds,
});
const checkOnly = (...kinds: ArgumentKind[]): MacroSignature => ({
  arguments: kinds,
  only: "check",
});

/**
 * Macros whose arguments are not all prose. Sections, captions, footnotes,
 * `\title`, citations, `\input`, `\include`, `\def`, `\begin` and `\end` are
 * handled by the parser itself.
 */
export const macroSignatures: Readonly<Record<string, MacroSignature>> = {
  // Cross-references and labels.
  label: args("key"),
  ref: args("key"),
  eqref: args("key"),
  pageref: args("key"),
  autoref: args("key"),
  cref: args("key"),
  Cref: args("key"),
  nameref: args("key"),
  bibitem: args("key"),
  hyperref: checkOnly("prose"),
  crefrange: checkOnly("key", "key"),
  Crefrange: checkOnly("key", "key"),

  // Packages, classes and files.
  usepackage: args("name"),
  RequirePackage: args("name"),
  documentclass: args("name"),
  includegraphics: args("path"),
  bibliography: args("path"),
  bibliographystyle: args("name"),
  addbibresource: args("path"),
  graphicspath: args("path"),
  input: args("path"),
  include: args("path"),
  subfile: args("path"),
  includeonly: args("path"),
  inputminted: checkOnly("name", "path"),
  lstinputlisting: checkOnly("path"),
  includepdf: checkOnly("path"),
  includesvg: checkOnly("path"),
  import: checkOnly("path", "path"),
  subimport: checkOnly("path", "path"),
  usetikzlibrary: checkOnly("name"),

  // Links.
  url: args("url"),
  href: args("url", "prose"),

  // Lengths, counters and layout.
  hspace: args("value"),
  vspace: args("value"),
  setlength: args("name", "value"),
  addtolength: args("name", "value"),
  setcounter: args("name", "value"),
  addtocounter: args("name", "value"),
  pagestyle: args("name"),
  thispagestyle: args("name"),
  pagenumbering: args("name"),
  numberwithin: args("name", "name"),
  rule: args("value", "value"),
  raisebox: args("value", "prose"),
  multicolumn: args("value", "value", "prose"),
  multirow: args("value", "value", "prose"),
  cline: args("value"),
  fontsize: checkOnly("value", "value"),

  // Colors.
  color: args("name"),
  textcolor: args("name", "prose"),
  colorbox: args("name", "prose"),
  definecolor: args("name", "name", "value"),
  cellcolor: checkOnly("name"),
  rowcolor: checkOnly("name"),

  // Settings.
  hypersetup: args("options"),
  geometry: args("options"),
  tikzset: checkOnly("options"),
  pgfplotsset: checkOnly("options"),
  lstset: checkOnly("options"),
  sisetup: checkOnly("options"),
  captionsetup: checkOnly("options"),
  setlist: checkOnly("options"),

  // Definitions.
  newcommand: args("name", "code"),
  renewcommand: args("name", "code"),
  providecommand: args("name", "code"),
  DeclareMathOperator: args("name", "code"),
  newenvironment: args("name", "code", "code"),
  renewenvironment: args("name", "code", "code"),
  newtheorem: args("name", "meta"),

  // Title page.
  author: args("meta"),
  date: args("meta"),
  thanks: args("meta"),

  // Units (siunitx).
  SI: checkOnly("value", "value"),
  qty: checkOnly("value", "value"),
  si: checkOnly("value"),
  unit: checkOnly("value"),
  num: checkOnly("value"),

  // Glossaries and acronyms.
  newacronym: checkOnly("key", "meta", "prose"),
  newglossaryentry: checkOnly("key", "options"),
  ...Object.fromEntries(
    [
      "gls",
      "Gls",
      "GLS",
      "glspl",
      "Glspl",
      "glsentrytext",
      "acrshort",
      "acrlong",
      "acrfull",
      "ac",
      "Ac",
      "acs",
      "acl",
      "acf",
      "acp",
      "Acp",
    ].map((name) => [name, checkOnly("key")]),
  ),
};
