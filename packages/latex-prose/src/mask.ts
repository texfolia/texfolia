/**
 * Blanks out comments and verbatim material (`\verb`, `verbatim`,
 * `lstlisting`, `minted`, `Verbatim`) with spaces, keeping every offset and
 * line break, so later scans can't match inside them. `\\` and `\%` are kept.
 */
export function maskLatexSource(text: string) {
  return text.replace(
    /\\verb\*?(?<delimiter>[^\w\s])[^\n]*?\k<delimiter>|\\begin\{(?<literal>verbatim\*?|lstlisting|minted|Verbatim)\}[\s\S]*?(?=\\end\{\k<literal>\}|$)|\\[\\%]|%[^\r\n]*/g,
    (match, _delimiter: string | undefined, literal: string | undefined) =>
      literal
        ? match.slice(0, literal.length + 8) +
          match.slice(literal.length + 8).replace(/[^\r\n]/g, " ")
        : match === "\\\\" || match === "\\%"
          ? match
          : match.replace(/[^\r\n]/g, " "),
  );
}
