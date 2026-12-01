import { decodeLatexWord } from "./accents.js";
import { extractProse } from "./extract.js";
import type { ProseOptions } from "../../test/reference/extract.js";
import type { WordCounts, WordEvent } from "../../test/reference/count.js";

export { decodeLatexWord, extractProse };
export { maskLatexSource } from "./mask.js";

/** The words of `extractProse`, as typed ranges and decoded words. */
export function extractWords(text: string, options: ProseOptions = {}) {
  const ranges: number[] = [];
  const words: string[] = [];
  for (const item of extractProse(text, options))
    if (item.type === "prose") {
      ranges.push(item.from, item.to);
      words.push(decodeLatexWord(text.slice(item.from, item.to)));
    }
  return { ranges: Uint32Array.from(ranges), words };
}

export function wordEvents(text: string): WordEvent[] {
  const events: WordEvent[] = [];
  function add(key: keyof WordCounts, preamble: boolean) {
    const last = events.at(-1);
    if (last?.type === "count" && !last.preamble === !preamble) last[key]++;
    else
      events.push({ type: "count", text: 0, headers: 0, captions: 0, [key]: 1, ...(preamble && { preamble }) });
  }
  for (const item of extractProse(text, { mode: "count" })) {
    if (item.type === "prose") {
      if (item.role !== "uncounted") add(item.role, item.preamble);
    } else if (item.type === "heading") add("headers", false);
    else if (item.type === "section") {
      const { level, line, title } = item;
      events.push({ type: "section", level, line, title });
    } else if (item.type === "include") events.push({ type: "include", target: item.target });
    else events.push({ type: "document", open: item.open });
  }
  return events;
}
