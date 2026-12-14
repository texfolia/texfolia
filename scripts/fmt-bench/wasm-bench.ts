/**
 * NAT-598: the web editor's formatting work in WebAssembly, warm, after each
 * edit: tex-fmt v0.5.7 against the Texfolia formatter. Run it with Bun
 * (JavaScriptCore) and Node 24 (V8).
 *
 * - `tex-fmt`: what the format worker did before NAT-598: tex-fmt's `main`,
 *   then `formatChanges` diffs its output into editor changes.
 * - `tex-fmt-only`: tex-fmt's `main` alone, for context.
 * - `texfolia`: what it does now: `Formatter.formatEdits`, decoded into the
 *   same `{ from, to, insert }` changes.
 *
 * usage: wasm-bench.ts --tex-fmt DIR --texfolia DIR [--iterations N]
 *   [--formatted] FILE...
 *
 * `--tex-fmt` is a `wasm-bindgen --target web` build of tex-fmt (see
 * tex-fmt-wasm/Dockerfile), `--texfolia` one of crates/texfolia_fmt_wasm
 * (`bun run turbo run bindings --filter=texfolia_fmt_wasm` writes it to
 * target/texfolia-fmt-wasm). `--formatted` formats each file with tex-fmt
 * first: the usual editor case. Files under 20 KB get more rounds, up to 20
 * times `--iterations`. Prints p50 and p95 in milliseconds.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { formatChanges } from "../../apps/web/src/features/editor/latex/format.ts";

type Change = { from: number; to: number; insert: string };
type TexfoliaFormatter = {
  formatEdits(text: string): Uint32Array;
  inserted(): string;
};

const args = process.argv.slice(2);
let texFmtDir = "";
let texfoliaDir = "target/texfolia-fmt-wasm";
let iterations = 200;
let formatted = false;
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--tex-fmt") texFmtDir = args[++i]!;
  else if (args[i] === "--texfolia") texfoliaDir = args[++i]!;
  else if (args[i] === "--iterations") iterations = Number(args[++i]);
  else if (args[i] === "--formatted") formatted = true;
  else files.push(args[i]!);
}

async function load(dir: string, name: string) {
  const module = await import(pathToFileURL(join(dir, `${name}.js`)).href);
  await module.default({
    module_or_path: await readFile(join(dir, `${name}_bg.wasm`)),
  });
  return module;
}

const texFmt = (await load(texFmtDir, "tex_fmt")) as {
  main(text: string, config: string): { output: string };
};
const { Formatter } = (await load(texfoliaDir, "fmt")) as {
  Formatter: new (
    wrap: boolean,
    wraplen: number,
    wrapmin: number | undefined,
    tabsize: number,
    tabs: boolean,
    formatTables: boolean,
    lists: string[],
    verbatims: string[],
    noIndentEnvs: string[],
    wrapChars: string,
  ) => TexfoliaFormatter;
};
// The editor's defaults: tex-fmt's.
const formatter = new Formatter(
  true,
  80,
  undefined,
  2,
  false,
  false,
  [],
  [],
  [],
  "",
);

function texfoliaChanges(text: string): Change[] {
  const numbers = formatter.formatEdits(text);
  const inserted = numbers.length ? formatter.inserted() : "";
  const changes: Change[] = [];
  let start = 0;
  for (let i = 0; i < numbers.length; i += 3) {
    const end = numbers[i + 2]!;
    changes.push({
      from: numbers[i]!,
      to: numbers[i + 1]!,
      insert: inserted.slice(start, end),
    });
    start = end;
  }
  return changes;
}

const percentile = (sorted: number[], p: number) =>
  sorted[Math.round((sorted.length - 1) * p)]!;

const runtime =
  (globalThis as { Bun?: unknown }).Bun === undefined ? "node" : "bun";
console.log("runtime\tfile\tbytes\tformatter\tp50_ms\tp95_ms");
for (const file of files) {
  let source = await readFile(file, "utf8");
  if (formatted) source = texFmt.main(source, "").output;
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10 && i + 1 < source.length) {
      lineStarts.push(i + 1);
    }
  }
  const samples: Record<string, number[]> = {
    "tex-fmt": [],
    "tex-fmt-only": [],
    texfolia: [],
  };
  const runs: [string, () => unknown][] = [
    ["tex-fmt", () => formatChanges(source, texFmt.main(source, "").output)],
    ["tex-fmt-only", () => texFmt.main(source, "")],
    ["texfolia", () => texfoliaChanges(source)],
  ];
  let seed = 0x2545f491;
  let inserted: number | undefined;
  // JavaScriptCore needs a couple of hundred calls before it optimizes the
  // glue; warm both formatters the same.
  // Small files take microseconds, where one interruption moves the p95:
  // give them up to 20 times the rounds.
  const rounds = Math.max(
    iterations,
    Math.min(
      Math.floor((iterations * 20_000) / Math.max(source.length, 1)),
      iterations * 20,
    ),
  );
  const warmup = 100;
  for (let round = 0; round < rounds + warmup; round++) {
    // Type a character at a line start, or delete the last one typed.
    if (inserted === undefined) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      inserted = lineStarts[(seed >>> 0) % lineStarts.length]!;
      source = `${source.slice(0, inserted)}x${source.slice(inserted)}`;
    } else {
      source = source.slice(0, inserted) + source.slice(inserted + 1);
      inserted = undefined;
    }
    const order = round % 2 ? [...runs].reverse() : runs;
    for (const [name, run] of order) {
      const start = performance.now();
      run();
      if (round >= warmup) samples[name]!.push(performance.now() - start);
    }
  }
  for (const [name, values] of Object.entries(samples)) {
    values.sort((a, b) => a - b);
    console.log(
      `${runtime}\t${file}\t${source.length}\t${name}\t${percentile(values, 0.5).toFixed(4)}\t${percentile(values, 0.95).toFixed(4)}`,
    );
  }
}
