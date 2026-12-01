// The benchmark suite, independent of where it runs: browsers (through
// run.ts) and Bun. Each workload is what the app does with the package.
import * as wasm from "../src/index.js";
import { core } from "../src/wasm/core.js";
import * as reference from "../test/reference/index.js";
import { JsProseDocument } from "./js/incremental.js";
import * as js from "./js/index.js";

export type Result = {
  document: string;
  size: number;
  workload: string;
  implementation: string;
  /** Median milliseconds per operation. */
  ms: number;
};

type Bench = { name: string; setup?: () => void; run: () => unknown; teardown?: () => void };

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
  while (samples.length < 5 || (performance.now() < until && samples.length < 50)) {
    const start = performance.now();
    for (let i = 0; i < batch; i++) run();
    samples.push((performance.now() - start) / batch);
  }
  samples.sort((a, b) => a - b);
  return samples[samples.length >> 1]!;
}

/** The document with one character typed in the middle of a word. */
function typed(text: string) {
  let at = text.length >> 1;
  while (at < text.length && !/[a-z]/.test(text[at]!)) at++;
  return text.slice(0, at) + "x" + text.slice(at);
}

function benches(text: string): [string, Bench[]][] {
  const edited = typed(text);
  let flip = false;
  const keystroke = () => ((flip = !flip) ? edited : text);
  const document = (mode: "count" | "check") => {
    let doc: wasm.ProseDocument | undefined;
    return {
      setup: () => void (doc = new wasm.ProseDocument(text, { mode })),
      teardown: () => doc?.free(),
      get: () => doc!,
    };
  };
  const count = document("count");
  const check = document("check");
  const jsDocument = (mode: "count" | "check") => {
    let doc: JsProseDocument | undefined;
    return { setup: () => void (doc = new JsProseDocument(text, { mode })), get: () => doc! };
  };
  const jsCount = jsDocument("count");
  const jsCheck = jsDocument("check");
  return [
    [
      "word count (wordEvents, per keystroke)",
      [
        { name: "TS (current)", run: () => reference.wordEvents(keystroke()) },
        { name: "JS optimized", run: () => js.wordEvents(keystroke()) },
        { name: "WASM full", run: () => wasm.wordEvents(keystroke()) },
        {
          name: "JS incremental",
          setup: jsCount.setup,
          run: () => {
            jsCount.get().setText(keystroke());
            return jsCount.get().wordEvents();
          },
        },
        {
          name: "WASM incremental",
          setup: count.setup,
          teardown: count.teardown,
          run: () => {
            count.get().setText(keystroke());
            return count.get().wordEvents();
          },
        },
      ],
    ],
    [
      "spelling words (check mode + decode, per keystroke)",
      [
        {
          name: "TS (current)",
          run: () => {
            const t = keystroke();
            const words: string[] = [];
            for (const item of reference.extractProse(t, { mode: "check" }))
              if (item.type === "prose") words.push(reference.decodeLatexWord(t.slice(item.from, item.to)));
            return words;
          },
        },
        { name: "JS optimized", run: () => js.extractWords(keystroke(), { mode: "check" }) },
        { name: "WASM full", run: () => wasm.extractWords(keystroke(), { mode: "check" }) },
        {
          name: "JS incremental",
          setup: jsCheck.setup,
          run: () => {
            jsCheck.get().setText(keystroke());
            return jsCheck.get().words();
          },
        },
        {
          name: "WASM incremental",
          setup: check.setup,
          teardown: check.teardown,
          run: () => {
            check.get().setText(keystroke());
            return check.get().words();
          },
        },
      ],
    ],
    [
      "maskLatexSource",
      [
        { name: "TS (current)", run: () => reference.maskLatexSource(keystroke()) },
        { name: "JS optimized", run: () => js.maskLatexSource(keystroke()) },
        { name: "WASM full", run: () => wasm.maskLatexSource(keystroke()) },
      ],
    ],
  ];
}

export function runSuite(documents: Record<string, string>, budget = 400): Result[] {
  const results: Result[] = [];
  for (const [name, text] of Object.entries(documents))
    for (const [workload, list] of benches(text))
      for (const bench of list) {
        bench.setup?.();
        const ms = measure(bench.run, budget);
        bench.teardown?.();
        results.push({ document: name, size: text.length, workload, implementation: bench.name, ms });
      }
  return results;
}

/** What loading the WebAssembly module costs: decoding base64, compiling, instantiating. */
export function wasmStartup() {
  const start = performance.now();
  const binary = atob(core);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const decoded = performance.now();
  const module = new WebAssembly.Module(bytes);
  const compiled = performance.now();
  new WebAssembly.Instance(module, {});
  const end = performance.now();
  return { decode: decoded - start, compile: compiled - decoded, instantiate: end - compiled, total: end - start };
}
