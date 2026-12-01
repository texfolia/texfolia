// Combining marks for LaTeX's text accent commands.
const marks: Record<string, string> = {
  "'": "\u0301",
  "`": "\u0300",
  "^": "\u0302",
  '"': "\u0308",
  "~": "\u0303",
  "=": "\u0304",
  ".": "\u0307",
};
const accent = /\\(['`^"~=.])\s*(?:\{\s*(\\[ij]|\p{L})\s*\}|(\p{L}))/gu;

/**
 * Turns a word's source, such as `caf\'e` or `na\"{\i}ve`, into the text it
 * typesets: accent commands become Unicode (NFC) and braces are dropped.
 */
export function decodeLatexWord(source: string) {
  return source
    .replace(
      accent,
      (_match, mark: string, braced?: string, bare?: string) =>
        (braced ?? bare ?? "").replace("\\", "") + (marks[mark] ?? ""),
    )
    .replace(/[{}]/g, "")
    .normalize("NFC");
}
