/**
 * NAT-585: the web editor's formatting work in WebAssembly, tex-fmt vs the
 * prototype, warm, after each edit. Runs in Bun (JavaScriptCore) and Node
 * (V8); see README.md.
 *
 * - `texfmt`: what the format worker does today: `formatLatex` from
 *   `@texfolia/fmt` (`wrap: false`, `formatTables: false`, the prototype's
 *   scope), then `formatChanges` diffs the output into editor changes.
 * - `texfmt-default`: the same with tex-fmt's defaults (wraps lines), for
 *   context, and `texfmt-default-format`: only its `formatLatex` call.
 * - `proto-warm`: `formatEdits` on a `forAnalysis` document that already
 *   holds the edited text (as the analysis worker's does), decoded into the
 *   same `{ from, to, insert }` changes.
 *
 * usage: wasm-bench.ts BINDINGS_DIR [--iterations N] [--formatted] FILE...
 * `--formatted` first formats each file with tex-fmt (`wrap: false`), so the
 * benchmark sees the usual editor case: a document that is already formatted.
 * BINDINGS_DIR holds `wasm-bindgen --target web` output of texfolia_wasm built
 * with `--features format-prototype`.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { formatChanges } from "../../apps/web/src/lib/editor/latex/format.ts";
import { formatLatex, initTexFmt } from "../../packages/fmt/src/index.ts";

type Change = { from: number; to: number; insert: string };
type ProtoDocument = {
  replace(from: number, to: number, text: Uint16Array): void;
  formatEdits(tabsize: number, tabs: boolean): Uint32Array;
  packedStrings(): string;
  free(): void;
};

const args = process.argv.slice(2);
const bindings = args.shift()!;
let iterations = 200;
let formatted = false;
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--iterations") iterations = Number(args[++i]);
  else if (args[i] === "--formatted") formatted = true;
  else files.push(args[i]!);
}

const glue = (await readdir(bindings)).find(
  (name) => name.endsWith(".js") && !name.endsWith(".d.ts"),
)!;
const module = await import(pathToFileURL(join(bindings, glue)).href);
await module.default({
  module_or_path: await readFile(
    join(bindings, glue.replace(/\.js$/, "_bg.wasm")),
  ),
});
await initTexFmt();
const LatexDocument = module.LatexDocument as {
  forAnalysis(text: Uint16Array): ProtoDocument;
};

const units = (text: string) => {
  const array = new Uint16Array(text.length);
  for (let i = 0; i < text.length; i++) array[i] = text.charCodeAt(i);
  return array;
};

function protoChanges(doc: ProtoDocument): Change[] {
  const numbers = doc.formatEdits(2, false);
  const strings = doc.packedStrings();
  const changes: Change[] = [];
  let offset = 0;
  for (let i = 0; i < numbers.length; i += 3) {
    const length = numbers[i + 2]!;
    changes.push({
      from: numbers[i]!,
      to: numbers[i + 1]!,
      insert: strings.slice(offset, offset + length),
    });
    offset += length;
  }
  return changes;
}

const percentile = (sorted: number[], p: number) =>
  sorted[Math.round((sorted.length - 1) * p)]!;

const runtime =
  (globalThis as { Bun?: unknown }).Bun === undefined ? "node" : "bun";
console.log("runtime\tfile\tKB\tmeasure\tp50_ms\tp95_ms");
for (const file of files) {
  let source = await readFile(file, "utf8");
  if (formatted) {
    source = (await formatLatex(source, { wrap: false, formatTables: false }))
      .output;
  }
  const doc = LatexDocument.forAnalysis(units(source));
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10 && i + 1 < source.length) {
      lineStarts.push(i + 1);
    }
  }
  const samples: Record<string, number[]> = {
    texfmt: [],
    "texfmt-default": [],
    "texfmt-default-format": [],
    "proto-warm": [],
  };
  let seed = 0x2545f491;
  let inserted: number | undefined;
  const warmup = 20;
  for (let round = 0; round < iterations + warmup; round++) {
    // Type a character at a line start, or delete the last one typed.
    if (inserted === undefined) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      inserted = lineStarts[(seed >>> 0) % lineStarts.length]!;
      source = `${source.slice(0, inserted)}x${source.slice(inserted)}`;
      doc.replace(inserted, inserted, units("x"));
    } else {
      source = source.slice(0, inserted) + source.slice(inserted + 1);
      doc.replace(inserted, inserted + 1, new Uint16Array());
      inserted = undefined;
    }
    const time = async (name: string, run: () => unknown) => {
      const start = performance.now();
      await run();
      if (round >= warmup) samples[name]!.push(performance.now() - start);
    };
    await time("texfmt", async () => {
      const result = await formatLatex(source, {
        wrap: false,
        formatTables: false,
      });
      return formatChanges(source, result.output);
    });
    await time("texfmt-default", async () => {
      const result = await formatLatex(source);
      return formatChanges(source, result.output);
    });
    await time("texfmt-default-format", () => formatLatex(source));
    await time("proto-warm", () => protoChanges(doc));
  }
  doc.free();
  const kb = Math.round(source.length / 1024);
  for (const [name, values] of Object.entries(samples)) {
    values.sort((a, b) => a - b);
    console.log(
      `${runtime}\t${file}\t${kb}\t${name}\t${percentile(values, 0.5).toFixed(3)}\t${percentile(values, 0.95).toFixed(3)}`,
    );
  }
}
