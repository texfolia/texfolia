// Times reading and searching the thesis from bench/build.sh, and reports the
// memory the parsed file keeps.
//
//   bun bench/run.ts [path/to/file.synctex.gz]
import { readSyncTex, type SyncTex } from "../src/index.ts";

const path =
  process.argv[2] ??
  new URL(".cache/thesis/main.synctex.gz", import.meta.url).pathname;
const file = Bun.file(path);
if (!(await file.exists())) {
  console.error(`Missing ${path}. Run \`bash bench/build.sh\` first.`);
  process.exit(1);
}
const bytes = new Uint8Array(await file.arrayBuffer());
const prefix = "/tmp/texfolia-bench/source/./";
const resolveInput = (input: string) =>
  input.startsWith(prefix) ? input.slice(prefix.length) : undefined;
const read = () => readSyncTex(new Blob([bytes]), { resolveInput });

const median = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
async function time<T>(runs: number, run: () => T | Promise<T>) {
  const times: number[] = [];
  let result!: T;
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    result = await run();
    times.push(performance.now() - start);
  }
  return { result, ms: median(times) };
}

await time(3, read); // Warm up.
const { result: synctex, ms: readMs } = await time(10, read);

Bun.gc(true);
const before =
  process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers;
const kept: SyncTex[] = [];
for (let i = 0; i < 5; i++) kept.push(await read());
Bun.gc(true);
const after =
  process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers;

const files = synctex.files;
const lines = files.flatMap((path) =>
  Array.from({ length: 200 }, (_, line) => [path, line + 1] as const),
);
const fresh = await read();
const first = await time(1, () => fresh.forward(files[0]!, 1));
const forward = await time(5, () => {
  for (const [path, line] of lines) synctex.forward(path, line);
});
let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const points = Array.from({ length: 2000 }, () => ({
  page: synctex.pages[Math.floor(random() * synctex.pages.length)]!,
  x: 72 + random() * 468,
  y: 72 + random() * 648,
}));
const inverse = await time(5, () => {
  for (const { page, x, y } of points) synctex.inverse(page, x, y);
});

const mib = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MiB`;
console.log(
  `file        ${mib(bytes.byteLength)} gzip, ${synctex.pages.length} pages, ${synctex.size.toLocaleString()} nodes`,
);
console.log(`read        ${readMs.toFixed(1)} ms (median of 10)`);
console.log(
  `memory      ${mib((after - before) / kept.length)} per parsed file`,
);
console.log(
  `forward     ${first.ms.toFixed(1)} ms first search (builds the line index)`,
);
console.log(
  `            ${((forward.ms / lines.length) * 1000).toFixed(1)} µs per search after`,
);
console.log(
  `inverse     ${((inverse.ms / points.length) * 1000).toFixed(1)} µs per search`,
);
