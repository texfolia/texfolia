// Benchmarks reading and searching the documents from bench/build.sh, for
// this checkout and, optionally, another Git revision, under Bun and Node.
// Each measurement runs bench/measure.ts in a fresh process, and the results
// print as a Markdown table.
//
//   bun bench/run.ts [--baseline <git ref>] [--runtime bun|node]... [filter]
//
// `filter` keeps the documents whose path contains it, such as `huge` or
// `large/xelatex`. Node is found on PATH, or set NODE to its path.
import { parseArgs } from "node:util";

import { build, cache, documents } from "./lib.ts";

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    baseline: { type: "string" },
    runtime: { type: "string", multiple: true },
  },
});
const here = new URL(".", import.meta.url).pathname;
const files = documents(positionals[0]);
const builds = [
  ...(values.baseline
    ? [{ name: values.baseline, library: await build(values.baseline) }]
    : []),
  { name: "this checkout", library: await build() },
];
const node = process.env.NODE ?? Bun.which("node");
const runtimes = values.runtime ?? (node ? ["bun", "node"] : ["bun"]);

type Result = {
  bytes: number;
  pages: number;
  nodes: number;
  readMs: number;
  peak: number;
  kept: number;
  firstForwardMs: number;
  forwardUs: number;
  firstInverseUs: number;
  inverseUs: number;
  samePageUs: number;
};

const mib = (n: number) => (n / 1024 / 1024).toFixed(1);
console.log(
  "| Document | Runtime | Build | Pages | Nodes | Read (ms) | Peak (MiB) | Kept (MiB) | First forward (ms) | Forward (µs) | First inverse (µs) | Inverse (µs) | Inverse, same page (µs) |",
);
console.log(`|${" --- |".repeat(13)}`);
for (const file of files)
  for (const runtime of runtimes)
    for (const { name, library } of builds) {
      const command =
        runtime === "node"
          ? [node!, "--expose-gc", `${here}measure.ts`]
          : ["bun", `${here}measure.ts`];
      const run = Bun.spawnSync([...command, library, `${cache}/${file}`], {
        stderr: "pipe",
      });
      if (run.exitCode) {
        const error = run.stderr.toString().trim().split("\n").at(-1);
        console.log(`| ${file} | ${runtime} | ${name} | failed: ${error} |`);
        continue;
      }
      const r = JSON.parse(run.stdout.toString()) as Result;
      const cells = [
        `${file.replace(".synctex.gz", "")} (${mib(r.bytes)} MiB gz)`,
        runtime,
        name,
        r.pages.toLocaleString("en"),
        r.nodes.toLocaleString("en"),
        r.readMs.toFixed(0),
        mib(r.peak),
        mib(r.kept),
        r.firstForwardMs.toFixed(1),
        r.forwardUs.toFixed(1),
        r.firstInverseUs.toFixed(1),
        r.inverseUs.toFixed(1),
        r.samePageUs.toFixed(1),
      ];
      console.log(`| ${cells.join(" | ")} |`);
    }
