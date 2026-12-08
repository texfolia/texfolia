/**
 * NAT-598: summarizes benchmark output (bench, wasm-bench.ts, cli-bench.sh)
 * per size bucket: on how many files Texfolia's p50 and p95 beat tex-fmt's,
 * and the smallest and median speedups. A file counts as a win only when
 * both its p50 and its p95 are faster.
 *
 * usage: summarize.ts [--baseline NAME] RESULTS.tsv...
 * NAME is the baseline formatter's column value, `tex-fmt` by default.
 */
import { readFile } from "node:fs/promises";

const args = process.argv.slice(2);
let baseline = "tex-fmt";
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--baseline") baseline = args[++i]!;
  else files.push(args[i]!);
}

const buckets = [
  ["tiny (< 2 KB)", 2048],
  ["small (2–20 KB)", 20480],
  ["medium (20–100 KB)", 102400],
  ["large (≥ 100 KB)", Infinity],
] as const;
const bucket = (bytes: number) => buckets.find(([, max]) => bytes < max)![0];
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
};

type Pair = { bytes: number; base?: number[]; ours?: number[] };
for (const file of files) {
  const [header, ...rows] = (await readFile(file, "utf8")).trim().split("\n");
  const columns = header!.split("\t");
  const at = (name: string) => columns.indexOf(name);
  const pairs = new Map<string, Pair>();
  for (const row of rows) {
    const cells = row.split("\t");
    if (cells.length !== columns.length || cells[0] === columns[0]) continue;
    const formatter = cells[at("formatter")]!;
    if (formatter !== baseline && formatter !== "texfolia") continue;
    const key = columns
      .filter(
        (name) => !["formatter", "p50_ms", "p95_ms", "bytes"].includes(name),
      )
      .map((name) => cells[at(name)])
      .join("\t");
    const pair = pairs.get(key) ?? { bytes: Number(cells[at("bytes")]) };
    const times = [Number(cells[at("p50_ms")]), Number(cells[at("p95_ms")])];
    if (formatter === baseline) pair.base = times;
    else pair.ours = times;
    pairs.set(key, pair);
  }
  console.log(`\n${file}`);
  console.log(
    "bucket\tfiles\tfaster p50+p95\tmin p50 ×\tmedian p50 ×\tmin p95 ×",
  );
  for (const [name] of buckets) {
    const group = [...pairs.values()].filter(
      (pair) => pair.base && pair.ours && bucket(pair.bytes) === name,
    );
    if (!group.length) continue;
    const p50 = group.map((pair) => pair.base![0]! / pair.ours![0]!);
    const p95 = group.map((pair) => pair.base![1]! / pair.ours![1]!);
    const wins = group.filter(
      (pair) =>
        pair.ours![0]! < pair.base![0]! && pair.ours![1]! < pair.base![1]!,
    ).length;
    console.log(
      [
        name,
        group.length,
        `${wins}/${group.length}`,
        Math.min(...p50).toFixed(2),
        median(p50).toFixed(2),
        Math.min(...p95).toFixed(2),
      ].join("\t"),
    );
  }
  for (const [key, pair] of pairs) {
    if (
      pair.base &&
      pair.ours &&
      !(pair.ours[0]! < pair.base[0]! && pair.ours[1]! < pair.base[1]!)
    ) {
      console.log(
        `not faster: ${key} ${pair.base.join(",")} vs ${pair.ours.join(",")}`,
      );
    }
  }
}
