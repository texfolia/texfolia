import { decodeCodes, outStrings, put, wasm } from "./wasm.js";

/**
 * Turns a word's source, such as `caf\'e` or `na\"{\i}ve`, into the text it
 * typesets: accent commands become Unicode (NFC) and braces are dropped.
 */
export function decodeLatexWord(source: string): string {
  wasm().decode(...put(source));
  return decodeCodes(outStrings()).normalize("NFC");
}
