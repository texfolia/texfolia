// Checks that this checkout answers exactly like another Git revision on the
// documents from bench/build.sh: forward search for the first 700 lines of
// every file and inverse search on a grid of points on every page (every
// seventh line and page for the huge documents). Use it after changing how
// files are stored or searched, alongside the tests against the synctex tool.
//
//   bun bench/compare.ts <git ref> [filter]
import { build, cache, documents, resolveInput } from "./lib.ts";

type SyncTex = {
  files: readonly string[];
  pages: readonly number[];
  forward(path: string, line: number): unknown[];
  inverse(page: number, x: number, y: number): unknown;
};
type Library = {
  readSyncTex(
    source: Uint8Array,
    options: { resolveInput: typeof resolveInput },
  ): Promise<SyncTex>;
};

const [ref, filter] = process.argv.slice(2);
if (!ref) throw new Error("Usage: bun bench/compare.ts <git ref> [filter]");
const [before, after] = (await Promise.all([
  build(ref).then((path) => import(path)),
  build().then((path) => import(path)),
])) as Library[];

let failed = false;
for (const file of documents(filter)) {
  const bytes = await Bun.file(`${cache}/${file}`).bytes();
  const a = await before!.readSyncTex(bytes, { resolveInput });
  const b = await after!.readSyncTex(bytes, { resolveInput });
  let checks = 0;
  let differences = 0;
  const compare = (x: unknown, y: unknown, what: string) => {
    checks++;
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (differences++ < 5)
      console.log(`  ${what}: ${JSON.stringify(x)} → ${JSON.stringify(y)}`);
  };
  compare(a.files, b.files, "files");
  compare(a.pages, b.pages, "pages");
  const step = file.startsWith("huge/") ? 7 : 1;
  for (const path of a.files)
    for (let line = 0; line <= 700; line += step)
      compare(a.forward(path, line), b.forward(path, line), `${path}:${line}`);
  for (let k = 0; k < a.pages.length; k += step) {
    const page = a.pages[k]!;
    for (let y = 0; y <= 800; y += 13)
      for (let x = 0; x <= 620; x += 17)
        compare(
          a.inverse(page, x, y),
          b.inverse(page, x, y),
          `page ${page} at ${x},${y}`,
        );
  }
  console.log(`${file}: ${checks} answers, ${differences} different`);
  failed ||= differences > 0;
}
process.exit(failed ? 1 : 0);
