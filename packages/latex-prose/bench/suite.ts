// The benchmark suite, independent of where it runs: browsers (through
// run.ts) and Bun. Each workload is what the app does on a keystroke.
import * as now from "../src/index.js";
import * as before from "../test/reference/index.js";

export type Result = {
  document: string;
  size: number;
  workload: string;
  implementation: string;
  /** Median milliseconds per operation. */
  ms: number;
};

type Bench = { name: string; setup?: () => void; run: () => unknown };

/** Median time per call, timing batches long enough for coarse clocks. */
function measure(run: () => unknown, budget: number) {
  for (let i = 0; i < 3; i++) run();
  let batch = 1;
  for (;;) {
    const start = performance.now();
    for (let i = 0; i < batch; i++) run();
    if (performance.now() - start >= 20 || batch >= 1 << 16) break;
    batch *= 2;
  }
  const samples: number[] = [];
  const until = performance.now() + budget;
  while (
    samples.length < 5 ||
    (performance.now() < until && samples.length < 50)
  ) {
    const start = performance.now();
    for (let i = 0; i < batch; i++) run();
    samples.push((performance.now() - start) / batch);
  }
  samples.sort((a, b) => a - b);
  return samples[samples.length >> 1] as number;
}

/** The document with one character typed in the middle of a word. */
function typed(text: string) {
  let at = text.length >> 1;
  while (at < text.length && !/[a-z]/.test(text[at] as string)) at++;
  return text.slice(0, at) + "x" + text.slice(at);
}

function benches(text: string): [string, Bench[]][] {
  const edited = typed(text);
  let flip = false;
  // Alternates between typing and deleting the character.
  const keystroke = () => {
    flip = !flip;
    return flip ? edited : text;
  };
  const document = (mode: now.ProseMode) => {
    let doc: now.ProseDocument | undefined;
    return {
      setup: () => {
        doc = new now.ProseDocument(text, { mode });
      },
      get: () => doc as now.ProseDocument,
    };
  };
  const count = document("count");
  const check = document("check");
  return [
    [
      "word count",
      [
        { name: "before", run: () => before.wordEvents(keystroke()) },
        { name: "wordEvents(text)", run: () => now.wordEvents(keystroke()) },
        {
          name: "ProseDocument",
          setup: count.setup,
          run: () => {
            count.get().setText(keystroke());
            return now.wordEvents(count.get());
          },
        },
      ],
    ],
    [
      "spelling words",
      [
        {
          name: "before",
          run: () => {
            const t = keystroke();
            const words: string[] = [];
            for (const item of before.extractProse(t, { mode: "check" }))
              if (item.type === "prose")
                words.push(before.decodeLatexWord(t.slice(item.from, item.to)));
            return words;
          },
        },
        {
          name: "extractWords(text)",
          run: () => now.extractWords(keystroke(), { mode: "check" }),
        },
        {
          name: "ProseDocument",
          setup: check.setup,
          run: () => {
            check.get().setText(keystroke());
            return check.get().words();
          },
        },
      ],
    ],
    [
      "extractProse (count)",
      [
        { name: "before", run: () => before.extractProse(keystroke()) },
        {
          name: "extractProse(text)",
          run: () => now.extractProse(keystroke()),
        },
      ],
    ],
    [
      "first open (new ProseDocument + words)",
      [
        {
          name: "ProseDocument",
          run: () =>
            new now.ProseDocument(keystroke(), { mode: "check" }).words(),
        },
      ],
    ],
  ];
}

export function runSuite(
  documents: Record<string, string>,
  budget = 400,
): Result[] {
  const results: Result[] = [];
  for (const [name, text] of Object.entries(documents))
    for (const [workload, list] of benches(text))
      for (const bench of list) {
        bench.setup?.();
        const ms = measure(bench.run, budget);
        results.push({
          document: name,
          size: text.length,
          workload,
          implementation: bench.name,
          ms,
        });
      }
  return results;
}
