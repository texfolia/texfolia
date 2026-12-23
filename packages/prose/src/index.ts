import initWasm, {
  Count,
  type InitInput,
  ProseDocument as WasmDocument,
} from "./wasm/prose.js";

/**
 * Where prose is. `text`, `headers` and `captions` are texcount's three counts
 * (captions include footnotes). `uncounted` is prose texcount leaves out, such
 * as float bodies and table cells.
 */
export type ProseRole = "text" | "headers" | "captions" | "uncounted";

/** A word of prose. */
export type ProseWord = {
  type: "word";
  /** Its range in the source, accent commands included. */
  from: number;
  to: number;
  /** The word as typeset: `caf\'e` is `café`. */
  text: string;
  role: ProseRole;
  /**
   * The word is typeset from the preamble, as `\title` is, so it counts even
   * though it is outside the document body.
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
  /** The heading that `\begin{abstract}` typesets. */
  | { type: "abstract"; from: number }
  /** `\input`, `\include` or `\subfile`, with its target as written. */
  | { type: "include"; from: number; target: string }
  /** `\begin{document}` (`open`) or `\end{document}`. */
  | { type: "document"; from: number; open: boolean };

export type ProseItem = ProseWord | ProseMarker;

/**
 * - `count`: texcount's rules, for word counts. Every word is reported whole,
 *   wherever it is.
 * - `check`: for spell checking. Arguments that hold keys, units or code are
 *   skipped too, words outside the document body are dropped unless typeset
 *   from the preamble, and `well-known` is two words.
 */
export type ProseMode = "count" | "check";

/**
 * How to read each macro's required arguments. Its optional ones are skipped,
 * and arguments after the listed ones are prose.
 */
export type ProseMacros = Readonly<
  Record<string, readonly ("prose" | "skip")[]>
>;

export type ProseOptions = {
  mode?: ProseMode;
  /** Macros of your own. They replace built-in ones of the same name. */
  macros?: ProseMacros;
};

/**
 * A run of prose, such as a paragraph, a heading or a footnote, as one line of
 * plain text for a grammar checker.
 */
export type ProseRun = {
  text: string;
  role: ProseRole;
  /**
   * The run may start in lowercase: it is a list item or a table cell, or goes
   * on after a footnote or an environment.
   */
  continued: boolean;
  /** Its range in the source. */
  from: number;
  to: number;
  /**
   * `from, to` pairs of `text` that stand for content the run can't show:
   * math (`X`), citations (`[1]`) and references (`1`).
   */
  placeholders: number[];
};

/**
 * Words by where they are, counted like texcount: macros, math, comments,
 * verbatim material and the preamble don't count.
 */
export type WordCounts = { text: number; headers: number; captions: number };

export type WordCountSection = WordCounts & {
  path: string;
  line: number;
  title: string;
  /** -1 for what comes before the first section. */
  level: number;
};

export type WordCountFile = WordCounts & { path: string };

export type WordCount = WordCounts & {
  total: number;
  sections: WordCountSection[];
  files: WordCountFile[];
};

/** Options for loading the WebAssembly module. */
export type ProseInitOptions = {
  /** Custom URL to `prose_bg.wasm`. Defaults to the bundled one. */
  wasmUrl?: string | URL;
  /** WebAssembly bytes, a response or a compiled `WebAssembly.Module`. */
  wasmModule?: InitInput | Promise<InitInput>;
};

async function defaultWasm(): Promise<InitInput> {
  const url = new URL("./wasm/prose_bg.wasm", import.meta.url);
  // fetch() doesn't read files in Node.
  if (url.protocol === "file:") {
    const specifier = "node:fs/promises";
    const fs = (await import(/* @vite-ignore */ specifier)) as {
      readFile: (path: URL) => Promise<Uint8Array>;
    };
    return fs.readFile(url);
  }
  return url;
}

let initialized: Promise<void> | undefined;

/**
 * Loads the WebAssembly module, which everything else here needs. Safe to call
 * more than once: later calls reuse the first one's promise.
 */
export function initProse(options: ProseInitOptions = {}): Promise<void> {
  initialized ??= (async () => {
    const input =
      options.wasmModule ?? options.wasmUrl ?? (await defaultWasm());
    await initWasm({ module_or_path: input });
  })().catch((error: unknown) => {
    initialized = undefined;
    throw error;
  });
  return initialized;
}

const roles: readonly ProseRole[] = [
  "text",
  "headers",
  "captions",
  "uncounted",
];

/** The text as UTF-16 code units, unpaired surrogates included. */
function units(text: string) {
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; i++) units[i] = text.charCodeAt(i);
  return units;
}

/** Reads a result: numbers, and the strings whose lengths are among them. */
function reader(numbers: Uint32Array, strings: string) {
  let index = 0;
  let offset = 0;
  const number = () => numbers[index++]!;
  return {
    more: () => index < numbers.length,
    number,
    string: () => strings.slice(offset, (offset += number())),
    list: <T>(read: () => T) => Array.from({ length: number() }, read),
  };
}

/**
 * One file's prose, kept up to date as its text changes. It lives in
 * WebAssembly memory: call `dispose` when done with it.
 */
export class ProseDocument {
  #document: WasmDocument;

  constructor(text: string, { mode, macros = {} }: ProseOptions = {}) {
    this.#document = new WasmDocument(
      units(text),
      mode === "check",
      Object.entries(macros).map((macro) => macro.flat().join(" ")),
    );
  }

  /** Replaces `from` to `to`, parsing again only what that can affect. */
  replace(from: number, to: number, insert: string): void {
    this.#document.replace(from, to, units(insert));
  }

  /** The words and structure, in source order. */
  items(): ProseItem[] {
    const numbers = this.#document.items();
    const { more, number, string } = reader(numbers, this.#document.strings());
    const items: ProseItem[] = [];
    while (more()) {
      const type = number();
      const from = number();
      const to = number();
      const text = string();
      const first = number();
      const second = number();
      if (type === 0)
        items.push({
          type: "word",
          from,
          to,
          text,
          role: roles[first]!,
          preamble: second === 1,
        });
      else if (type === 1)
        items.push({
          type: "section",
          from,
          level: first,
          title: text,
          line: second,
        });
      else if (type === 2) items.push({ type: "abstract", from });
      else if (type === 3) items.push({ type: "include", from, target: text });
      else items.push({ type: "document", from, open: first === 1 });
    }
    return items;
  }

  /**
   * The prose as runs of plain text: paragraphs, headings, captions,
   * footnotes, list items and table cells, read as in `check` mode. LaTeX is
   * read the way it typesets: spacing and ties become one space, `--` and
   * `---` become dashes and markup such as `\emph{` disappears.
   */
  runs(): ProseRun[] {
    const numbers = this.#document.runs();
    const read = reader(numbers, this.#document.strings());
    const runs: ProseRun[] = [];
    while (read.more())
      runs.push({
        text: read.string(),
        role: roles[read.number()]!,
        continued: read.number() === 1,
        from: read.number(),
        to: read.number(),
        placeholders: read.list(() => [read.number(), read.number()]).flat(),
      });
    return runs;
  }

  /**
   * The source of `from` to `to` in the text of a run, by its index in the
   * last `runs()`. A range inside something that isn't copied as it is, such
   * as a word with an accent command or a placeholder, grows to all of it.
   */
  source(run: number, from: number, to: number): { from: number; to: number } {
    const range = this.#document.source(run, from, to);
    return { from: range[0]!, to: range[1]! };
  }

  dispose(): void {
    this.#document.free();
  }
}

/**
 * The words of one LaTeX file and the sections, includes and document markers
 * between them. To read a file again after edits, keep a `ProseDocument`.
 */
export function extractProse(
  text: string,
  options?: ProseOptions,
): ProseItem[] {
  const document = new ProseDocument(text, options);
  try {
    return document.items();
  } finally {
    document.dispose();
  }
}

/** Counts a project's words from its main file, following includes. */
export function countWords(
  files: Iterable<readonly [path: string, text: string]>,
  main: string,
): WordCount {
  const count = new Count([...files].flat(), main);
  try {
    const { number, string, list } = reader(count.numbers(), count.strings());
    const counts = () => ({
      text: number(),
      headers: number(),
      captions: number(),
    });
    const totals = counts();
    return {
      ...totals,
      total: totals.text + totals.headers + totals.captions,
      sections: list(() => ({
        path: string(),
        line: number(),
        title: string(),
        level: number() - 1,
        ...counts(),
      })),
      files: list(() => ({ path: string(), ...counts() })),
    };
  } finally {
    count.free();
  }
}
