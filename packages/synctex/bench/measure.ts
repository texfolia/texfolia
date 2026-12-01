// Measures one build of the library on one SyncTeX file, in a fresh process,
// and prints the results as JSON. Runs under Bun and Node (24+), so it uses
// no Bun APIs. bench/run.ts runs it for every build, file and runtime.
//
//   bun bench/measure.ts <library.js> <file.synctex.gz>
//   node --expose-gc bench/measure.ts <library.js> <file.synctex.gz>
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

type Box = { page: number };
type SyncTex = {
  files: readonly string[];
  pages: readonly number[];
  size: number;
  forward(path: string, line: number): Box[];
  inverse(page: number, x: number, y: number): Box | null;
};
type Library = {
  readSyncTex(
    source: Uint8Array,
    options: { resolveInput(path: string): string | undefined },
  ): Promise<SyncTex>;
};

const [library, path] = process.argv.slice(2);
if (!library || !path)
  throw new Error("Usage: measure.ts <library.js> <file.synctex.gz>");
const { readSyncTex } = (await import(pathToFileURL(library).href)) as Library;
const gc = () =>
  (
    (globalThis as { gc?: () => void }).gc ??
    (globalThis as { Bun?: { gc(sync: boolean): void } }).Bun?.gc.bind(
      null,
      true,
    )
  )?.();

const bytes = new Uint8Array(await readFile(path));
// bench/build.sh compiles in /tmp/bench/source.
const prefix = "/tmp/bench/source/./";
const resolveInput = (input: string) =>
  input.startsWith(prefix) ? input.slice(prefix.length) : undefined;
const read = () => readSyncTex(bytes, { resolveInput });

// Peak memory first, while nothing else has run: the most the process grew
// above where it started, so it counts garbage the parse left for later too.
gc();
const startRss = process.memoryUsage().rss;
const startHeap = heap();
let synctex: SyncTex | null = await read();
const peak = process.resourceUsage().maxRSS * 1024 - startRss;
// Collect twice, a turn apart, so that the streams' buffers are gone too.
gc();
await new Promise((resolve) => setTimeout(resolve, 0));
gc();
const kept = heap() - startHeap;

const median = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
async function time(runs: number, run: () => unknown) {
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
  }
  return median(times);
}

const nodes = synctex.size;
const runs = nodes > 2_000_000 ? 5 : 10;
await time(2, read); // Warm up.
synctex = null;
const readMs = await time(runs, read);

synctex = await read();
const files = synctex.files;
// Every line of every file, up to 400 per file.
const lines = files.flatMap((file) =>
  Array.from({ length: 400 }, (_, line) => [file, line + 1] as const),
);
const s = synctex;
const firstForwardMs = await time(1, () => s.forward(files[0]!, 1));
const forwardMs = await time(5, () => {
  for (const [file, line] of lines) s.forward(file, line);
});
let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const points = Array.from({ length: 4000 }, () => ({
  page: s.pages[Math.floor(random() * s.pages.length)]!,
  x: 72 + random() * 468,
  y: 72 + random() * 648,
}));
const inverse = () => {
  for (const { page, x, y } of points) s.inverse(page, x, y);
};
const firstInverseMs = await time(1, inverse);
const inverseMs = await time(5, inverse);
// The same points, all on one page, as when clicking around the page shown.
const middle = s.pages[s.pages.length >> 1]!;
const samePageMs = await time(5, () => {
  for (const { x, y } of points) s.inverse(middle, x, y);
});

console.log(
  JSON.stringify({
    bytes: bytes.byteLength,
    pages: synctex.pages.length,
    nodes,
    readMs,
    peak,
    kept,
    firstForwardMs,
    forwardUs: (forwardMs / lines.length) * 1000,
    firstInverseUs: (firstInverseMs / points.length) * 1000,
    inverseUs: (inverseMs / points.length) * 1000,
    samePageUs: (samePageMs / points.length) * 1000,
  }),
);

function heap() {
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return heapUsed + arrayBuffers;
}
