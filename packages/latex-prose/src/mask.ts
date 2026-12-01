import { decodeCodes, outStrings, put, wasm } from "./wasm.js";

/**
 * Blanks out comments and verbatim material (`\verb`, `verbatim`,
 * `lstlisting`, `minted`, `Verbatim`) with spaces, keeping every offset and
 * line break, so later scans can't match inside them. `\\` and `\%` are kept.
 */
export function maskLatexSource(text: string): string {
  wasm().mask(...put(text));
  return decodeCodes(outStrings());
}
