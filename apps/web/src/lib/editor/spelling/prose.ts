import { decodeLatexWord, extractProse } from "@texfolia/latex-prose";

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
 */
export function proseWords(text: string): ProseWord[] {
  const words: ProseWord[] = [];
  for (const item of extractProse(text, { mode: "check" })) {
    if (item.type !== "prose") continue;
    const word = decodeLatexWord(text.slice(item.from, item.to));
    if (checkable(word)) words.push({ from: item.from, to: item.to, word });
  }
  return words;
}
