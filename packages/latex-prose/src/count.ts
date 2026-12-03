import { ProseDocument } from "./extract.js";
import { resolveTexInclude } from "./scan.js";

/**
 * Texcount-style word counting. Like texcount's default totals, body text,
 * headings and captions/footnotes are counted, while macros, math, comments,
 * verbatim material and the preamble are not.
 */
export type WordCounts = { text: number; headers: number; captions: number };

export type WordCountSection = WordCounts & {
  path: string;
  line: number;
  title: string;
  level: number;
};

export type WordCountFile = WordCounts & { path: string };

export type WordCount = WordCounts & {
  total: number;
  sections: WordCountSection[];
  files: WordCountFile[];
};

export const emptyWordCount: WordCount = {
  text: 0,
  headers: 0,
  captions: 0,
  total: 0,
  sections: [],
  files: [],
};

/** A file's word counts and structure, small enough to keep per file. */
export type WordEvent =
  // `preamble` counts are kept outside the document body, like \title.
  | ({ type: "count"; preamble?: boolean } & WordCounts)
  | { type: "section"; level: number; title: string; line: number }
  | { type: "include"; target: string }
  | { type: "document"; open: boolean };

/**
 * Converts a file into word-count events that `countWords` stitches across
 * includes. Consecutive words are folded into one `count` event.
 *
 * Pass a `ProseDocument` (in the default `count` mode) to count a file you
 * keep up to date with `setText`.
 */
export function wordEvents(source: string | ProseDocument): WordEvent[] {
  const document =
    typeof source === "string" ? new ProseDocument(source) : source;
  if (document.mode !== "count")
    throw new TypeError("wordEvents needs a ProseDocument in count mode.");
  const events: WordEvent[] = [];
  let last: ({ type: "count"; preamble?: boolean } & WordCounts) | undefined;
  function add(key: keyof WordCounts, preamble: boolean) {
    if (last && Boolean(last.preamble) === Boolean(preamble)) last[key]++;
    else {
      last = {
        type: "count",
        text: 0,
        headers: 0,
        captions: 0,
        ...(preamble && { preamble }),
      };
      last[key] = 1;
      events.push(last);
    }
  }
  for (const item of document.rawItems()) {
    if (item.type !== "prose" && item.type !== "heading") last = undefined;
    if (item.type === "prose") {
      if (item.role !== "uncounted") add(item.role, item.preamble);
    } else if (item.type === "heading") add("headers", false);
    else if (item.type === "section") {
      const { level, line, title } = item;
      events.push({ type: "section", level, line, title });
    } else if (item.type === "include")
      events.push({ type: "include", target: item.target });
    else events.push({ type: "document", open: item.open });
  }
  return events;
}

const zero = (): WordCounts => ({ text: 0, headers: 0, captions: 0 });

/** Totals a project's word count from its main file, following includes. */
export function countWords(
  events: ReadonlyMap<string, readonly WordEvent[]>,
  root: string | undefined,
): WordCount {
  const result: WordCount = { ...zero(), total: 0, sections: [], files: [] };
  const rootEvents = root ? events.get(root) : undefined;
  if (!root || !rootEvents) return result;
  const paths = new Set(events.keys());
  const files = new Map<string, WordCountFile>();
  // Like texcount, only the document body counts when the main file has one.
  let active = !rootEvents.some((event) => event.type === "document");
  let section: WordCountSection | undefined;
  const visiting = new Set<string>();

  function tally(path: string, counts: WordCounts) {
    if (!section) {
      section = { ...zero(), path, line: 1, title: "Front matter", level: -1 };
      result.sections.push(section);
    }
    let file = files.get(path);
    if (!file) files.set(path, (file = { ...zero(), path }));
    for (const key of ["text", "headers", "captions"] as const) {
      section[key] += counts[key];
      file[key] += counts[key];
      result[key] += counts[key];
    }
  }

  function walk(path: string) {
    const list = events.get(path);
    if (!list || visiting.has(path)) return;
    visiting.add(path);
    for (const event of list) {
      if (event.type === "document") active = event.open;
      else if (event.type === "count" && event.preamble) tally(path, event);
      else if (event.type === "include") {
        const target = resolveTexInclude(path, event.target, paths);
        if (target) walk(target);
      } else if (!active) continue;
      else if (event.type === "section") {
        const { level, line, title } = event;
        section = { ...zero(), path, level, line, title };
        result.sections.push(section);
      } else if (event.type === "count") tally(path, event);
    }
    visiting.delete(path);
  }
  walk(root);
  result.total = result.text + result.headers + result.captions;
  result.files = [...files.values()];
  return result;
}
