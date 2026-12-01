// Runs the TypeScript parser, its tuned copy and the Rust/WASM port in
// headless Chromium (Playwright, from apps/web), on the pdfLaTeX cases and
// the fixtures. Writes bench/results/browser.json.
//
//   bun bench/browser.ts [--quick]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { wasmPath } from "./candidates.js";
import { fixtureCases, largeCases } from "./cases.js";
import { parseTs } from "./parity.js";
import type { RuntimeCase } from "./runtime-entry.js";

const bench = import.meta.dir;
const quick = process.argv.includes("--quick");
// Playwright is a dependency of apps/web, not of this package.
type Page = {
  on(event: "console", listener: (message: { text(): string }) => void): void;
  on(event: "pageerror", listener: (error: Error) => void): void;
  goto(url: string): Promise<unknown>;
};
type Browser = {
  newPage(): Promise<Page>;
  version(): string;
  close(): Promise<void>;
};
const { chromium } = createRequire(
  join(bench, "../../../apps/web/package.json"),
)("playwright") as {
  chromium: { launch(options: { headless: boolean }): Promise<Browser> };
};

const cases: RuntimeCase[] = [
  ...largeCases().filter((c) => c.name.includes("/pdflatex.")),
  // Every fixture, as one case per log, without hints.
  ...fixtureCases().filter((c) => !c.hints),
].map((c) => ({ ...c, diagnosticsJson: JSON.stringify(parseTs(c)) }));

const bundle = await Bun.build({
  entrypoints: [join(bench, "browser-page.ts")],
  target: "browser",
  minify: true,
});
if (!bundle.success) throw new AggregateError(bundle.logs, "bundle failed");
const script = await bundle.outputs[0]!.text();

// Cross-origin isolation gives performance.now() 5 µs resolution, not 100 µs.
const isolated = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
let resolveResults: (value: unknown) => void;
const results = new Promise((resolve) => (resolveResults = resolve));
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/")
      return new Response(
        `<!doctype html><meta charset="utf-8"><title>latex-log bench</title><script type="module" src="/page.js"></script>`,
        { headers: { "Content-Type": "text/html", ...isolated } },
      );
    if (pathname === "/page.js")
      return new Response(script, {
        headers: { "Content-Type": "text/javascript", ...isolated },
      });
    if (pathname === "/parser.wasm")
      return new Response(readFileSync(wasmPath), {
        headers: { "Content-Type": "application/wasm", ...isolated },
      });
    if (pathname === "/cases.json")
      return Response.json(
        { cases, budgetMs: quick ? 300 : 1500 },
        { headers: isolated },
      );
    if (pathname === "/results") {
      resolveResults(await request.json());
      return new Response("ok");
    }
    return new Response("not found", { status: 404 });
  },
});

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on("console", (message) => console.log(`  [page] ${message.text()}`));
page.on("pageerror", (error) => console.error(error));
await page.goto(`http://127.0.0.1:${server.port}/`);
const output = (await results) as Record<string, unknown>;
const version = browser.version();
await browser.close();
server.stop(true);

mkdirSync(join(bench, "results"), { recursive: true });
writeFileSync(
  join(bench, "results", "browser.json"),
  JSON.stringify(
    {
      date: new Date().toISOString(),
      browser: `Chromium ${version}`,
      ...output,
    },
    null,
    2,
  ) + "\n",
);
console.log("Wrote bench/results/browser.json");
