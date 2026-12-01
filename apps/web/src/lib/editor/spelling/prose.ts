import { extractWords, ProseDocument } from "@texfolia/latex-prose";

/** A prose word to spell check, with its range in the source. */
export type ProseWord = { from: number; to: number; word: string };

/** Whether a word is worth checking: acronyms and numbers are skipped. */
function checkable(word: string) {
  if (word.length < 2 || /\p{N}|\\/u.test(word)) return false;
  return word !== word.toUpperCase() || word === word.toLowerCase();
}

/**
 * Finds the prose words in a LaTeX file with `@texfolia/latex-prose` in its
 * check mode: commands, environment names, math, comments, verbatim material,
 * keys, paths, units and the preamble (except `\title`) are skipped, and
 * hyphenated and dotted runs such as `well-known` are checked part by part.
 * Pass a `ProseDocument` in check mode, kept up to date with `setText`, to
 * parse again only what changed.
 */
export function proseWords(source: string | ProseDocument): ProseWord[] {
  const { ranges, words: decoded } =
    typeof source === "string"
      ? extractWords(source, { mode: "check" })
      : source.words();
  const words: ProseWord[] = [];
  for (let i = 0; i < decoded.length; i++) {
    const word = decoded[i] as string;
    if (checkable(word))
      words.push({
        from: ranges[2 * i] as number,
        to: ranges[2 * i + 1] as number,
        word,
      });
  }
  return words;
}
