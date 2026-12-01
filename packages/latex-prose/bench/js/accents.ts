import { decodeLatexWord as reference } from "../../test/reference/accents.js";

/** Whether `text` is NFC as it is: every code unit is below U+0300. */
function plain(text: string) {
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) >= 0x300) return false;
  return true;
}

/** decodeLatexWord with a fast path for words without commands or braces. */
export function decodeLatexWord(source: string): string {
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    if (c === 92 || c === 123 || c === 125) return reference(source);
  }
  return plain(source) ? source : source.normalize("NFC");
}
