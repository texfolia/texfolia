import type { WordCounts, WordEvent } from "./count.js";
import type { MacroSignature } from "./macros.js";
import {
  decodeCodes,
  outNumbers,
  outStrings,
  put,
  putCodes,
  wasm,
} from "./wasm.js";

/**
 * Where a span of prose is. `text`, `headers` and `captions` are texcount's
 * three counts (captions include footnotes). `uncounted` is prose texcount
 * leaves out, such as float bodies and table cells.
 */
export type ProseRole = "text" | "headers" | "captions" | "uncounted";

/** A word of prose and its range in the source. */
export type ProseSpan = {
  type: "prose";
  from: number;
  to: number;
  role: ProseRole;
  /**
   * The word is typeset from the preamble, such as `\title`, so it counts
   * even though it is outside the document body.
   */
  preamble: boolean;
};

/** Document structure, reported in source order between the words. */
export type ProseMarker =
  /** A sectioning command; `level` is 0 for `\part` to 6 for `\subparagraph`. */
  | {
      type: "section";
      from: number;
      level: number;
      title: string;
      line: number;
    }
  /** A heading the class typesets without a source word, such as Abstract. */
  | { type: "heading"; from: number; title: string }
  /** `\input`, `\include` or `\subfile`, with its target as written. */
  | { type: "include"; from: number; target: string }
  /** `\begin{document}` (`open`) or `\end{document}`. */
  | { type: "document"; from: number; open: boolean };

export type ProseItem = ProseSpan | ProseMarker;

/**
 * - `count`: texcount's rules, for word counts. Every word is reported whole,
 *   wherever it is; the caller decides what the document body is.
 * - `check`: for spell and grammar checking. Arguments that hold keys, paths,
 *   units or code are skipped too (signatures with `only: "check"`), words
 *   outside the document body are dropped unless typeset from the preamble,
 *   and hyphenated or dotted words such as `well-known` are split into parts.
 */
export type ProseMode = "count" | "check";

export type ProseOptions = {
  mode?: ProseMode;
  /** More macro signatures, which take precedence over the built-in ones. */
  macros?: Readonly<Record<string, MacroSignature>>;
};

/** Words as typed arrays, which are cheap to get out of WebAssembly. */
export type ProseWords = {
  /** `from, to` pairs: each word's range in the source. */
  ranges: Uint32Array;
  /** Each word as typeset, as from `decodeLatexWord`. */
  words: string[];
};

const roles: readonly ProseRole[] = ["text", "headers", "captions", "uncounted"];
const kindCodes: Record<string, number> = {
  prose: 0,
  key: 1,
  name: 2,
  path: 3,
  url: 4,
  value: 5,
  options: 6,
  code: 7,
  meta: 8,
};

const noMacros: Readonly<Record<string, MacroSignature>> = {};
// Signature tables in the module, per mode and macros object.
const tables = [
  new WeakMap<object, number>(),
  new WeakMap<object, number>(),
] as const;

function signatures(mode: ProseMode, macros: object) {
  const check = mode === "check" ? 1 : 0;
  let handle = tables[check].get(macros);
  if (handle === undefined) {
    const codes: number[] = [];
    for (const [name, signature] of Object.entries(macros) as [
      string,
      MacroSignature,
    ][]) {
      codes.push(name.length);
      for (let i = 0; i < name.length; i++) codes.push(name.charCodeAt(i));
      codes.push(signature.only === "check" ? 1 : 0);
      codes.push(signature.arguments.length);
      for (const kind of signature.arguments) codes.push(kindCodes[kind] ?? 9);
    }
    handle = wasm().signatures_new(check, ...putCodes(codes));
    // Tables stay for the macros object's lifetime; they are small.
    tables[check].set(macros, handle);
  }
  return handle;
}

const registry = new FinalizationRegistry<number>((document) =>
  wasm().document_free(document),
);

function tooDeep(): never {
  throw new RangeError("The LaTeX source nests groups too deeply.");
}

/**
 * One file's prose, kept up to date as its text changes. `setText` parses
 * again only the part of the file an edit can affect, so keeping a document
 * per open file makes repeated word counts and checks of large files cheap.
 *
 * It holds memory in the WebAssembly module until `free` is called (or it is
 * garbage collected).
 */
export class ProseDocument {
  #handle: number;
  #check: 0 | 1;

  constructor(text: string, { mode = "count", macros }: ProseOptions = {}) {
    this.#check = mode === "check" ? 1 : 0;
    const handle = wasm().document_new(
      signatures(mode, macros ?? noMacros),
      ...put(text),
    );
    if (!handle) tooDeep();
    this.#handle = handle;
    registry.register(this, handle, this);
  }

  #live() {
    if (!this.#handle) throw new Error("The ProseDocument was freed.");
    return this.#handle;
  }

  /** Replaces the text, parsing again only what changed. */
  setText(text: string) {
    const handle = this.#live();
    if (!wasm().document_set_text(handle, ...put(text))) {
      this.free();
      tooDeep();
    }
  }

  /** How many characters the last `setText` parsed again. */
  get reparsed(): number {
    return wasm().document_reparsed(this.#live());
  }

  /** The words and structure, as `extractProse` returns them. */
  items(): ProseItem[] {
    wasm().document_items(this.#live(), this.#check);
    return readItems();
  }

  /** The words' ranges and decoded text. */
  words(): ProseWords {
    wasm().document_words(this.#live(), this.#check);
    return readWords();
  }

  /** The word-count events of `wordEvents`, for a document in `count` mode. */
  wordEvents(): WordEvent[] {
    wasm().document_word_events(this.#live());
    return readWordEvents();
  }

  /** The module's handle, for tests. @internal */
  static handle(document: ProseDocument) {
    return document.#live();
  }

  free() {
    if (!this.#handle) return;
    registry.unregister(this);
    wasm().document_free(this.#handle);
    this.#handle = 0;
  }

  [Symbol.dispose]() {
    this.free();
  }
}

function readItems(): ProseItem[] {
  const numbers = outNumbers();
  const strings = outStrings();
  const string = (start: number, length: number) =>
    decodeCodes(strings.subarray(start, start + length));
  const items: ProseItem[] = [];
  for (let i = 0; i < numbers.length; i += 5) {
    const tag = numbers[i] as number;
    const from = numbers[i + 1] as number;
    switch (tag & 15) {
      case 0:
        items.push({
          type: "prose",
          from,
          to: numbers[i + 2] as number,
          role: roles[(tag >> 4) & 15] as ProseRole,
          preamble: (tag & 256) !== 0,
        });
        break;
      case 1:
        items.push({
          type: "section",
          from,
          level: (tag >> 4) & 15,
          line: numbers[i + 2] as number,
          title: string(numbers[i + 3] as number, numbers[i + 4] as number),
        });
        break;
      case 2:
        items.push({ type: "heading", from, title: "Abstract" });
        break;
      case 3:
        items.push({
          type: "include",
          from,
          target: string(numbers[i + 3] as number, numbers[i + 4] as number),
        });
        break;
      default:
        items.push({ type: "document", from, open: (tag & 256) !== 0 });
    }
  }
  return items;
}

function readWords(): ProseWords {
  const numbers = outNumbers();
  const count = numbers.length / 3;
  const ranges = new Uint32Array(count * 2);
  const words = new Array<string>(count);
  const all = decodeCodes(outStrings());
  let start = 0;
  for (let n = 0; n < count; n++) {
    ranges[2 * n] = numbers[3 * n] as number;
    ranges[2 * n + 1] = numbers[3 * n + 1] as number;
    const end = numbers[3 * n + 2] as number;
    const stop = end & 0x7fffffff;
    const word = all.slice(start, stop);
    words[n] = end & 0x80000000 ? word.normalize("NFC") : word;
    start = stop;
  }
  return { ranges, words };
}

function readWordEvents(): WordEvent[] {
  const numbers = outNumbers();
  const strings = outStrings();
  const string = (start: number, length: number) =>
    decodeCodes(strings.subarray(start, start + length));
  const events: WordEvent[] = [];
  for (let i = 0; i < numbers.length; i += 5) {
    const tag = numbers[i] as number;
    switch (tag & 15) {
      case 0: {
        const counts: { type: "count" } & WordCounts = {
          type: "count",
          text: numbers[i + 1] as number,
          headers: numbers[i + 2] as number,
          captions: numbers[i + 3] as number,
        };
        events.push(tag & 256 ? { ...counts, preamble: true } : counts);
        break;
      }
      case 1:
        events.push({
          type: "section",
          level: (tag >> 4) & 15,
          line: numbers[i + 1] as number,
          title: string(numbers[i + 2] as number, numbers[i + 3] as number),
        });
        break;
      case 2:
        events.push({
          type: "include",
          target: string(numbers[i + 1] as number, numbers[i + 2] as number),
        });
        break;
      default:
        events.push({ type: "document", open: (tag & 256) !== 0 });
    }
  }
  return events;
}

/** Runs `read` on a short-lived document. */
function once<T>(
  text: string,
  options: ProseOptions,
  read: (document: ProseDocument) => T,
) {
  const document = new ProseDocument(text, options);
  try {
    return read(document);
  } finally {
    document.free();
  }
}

/**
 * Extracts the prose of one LaTeX file: its words, each with its range in
 * `text`, and the sections, includes and document markers between them.
 * Commands, math, comments, verbatim material and non-prose macro arguments
 * are skipped. Ranges are UTF-16 offsets into `text`; a word's range covers
 * its accent commands, so `caf\'e` is one word (see `decodeLatexWord`).
 */
export function extractProse(
  text: string,
  options: ProseOptions = {},
): ProseItem[] {
  return once(text, options, (document) => document.items());
}

/**
 * The words `extractProse` reports, as typed ranges and decoded words. This
 * is much cheaper than `extractProse` for spell checking a large file.
 */
export function extractWords(
  text: string,
  options: ProseOptions = {},
): ProseWords {
  return once(text, options, (document) => document.words());
}

/**
 * Converts a file into word-count events that `countWords` stitches across
 * includes. Consecutive words are folded into one `count` event.
 */
export function wordEvents(text: string): WordEvent[] {
  return once(text, {}, (document) => document.wordEvents());
}
