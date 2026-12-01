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
export function decodeLatexWord(source: string): string {
  // Most words have no commands or braces, and text below U+0300 is NFC.
  let composed = true;
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    if (c === 92 || c === 123 || c === 125) return decode(source);
    if (c >= 0x300) composed = false;
  }
  return composed ? source : source.normalize("NFC");
}

function decode(source: string) {
  return source
    .replace(
      accent,
      (_match, mark: string, braced?: string, bare?: string) =>
        (braced ?? bare ?? "").replace("\\", "") + (marks[mark] ?? ""),
    )
    .replace(/[{}]/g, "")
    .normalize("NFC");
}
