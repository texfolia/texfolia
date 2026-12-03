// Browser check for LaTeX-aware spelling and grammar: the Harper worker, its
// lazily fetched WebAssembly binary and CodeMirror diagnostics all run for real.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import { createServer } from "vite";

import type { SpellingTest } from "./spelling/browser";

declare global {
  interface Window {
    spellingTest: SpellingTest;
  }
}

const webRoot = fileURLToPath(new URL("../", import.meta.url));

const vite = await createServer({
  configFile: false,
  root: webRoot,
  logLevel: "warn",
  // Harper finds its binary next to its module, which pre-bundling would move.
  optimizeDeps: {
    entries: ["test/spelling/browser.tsx"],
    exclude: ["harper.js"],
  },
  plugins: [
    {
      name: "spelling-fixture",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url !== "/") return next();
          response.setHeader("Content-Type", "text/html");
          response.end(
            '<!doctype html><html><body><div id="root"></div><script type="module" src="/test/spelling/browser.tsx"></script></body></html>',
          );
        });
      },
    },
  ],
  resolve: { alias: { "#": `${webRoot}src` } },
  server: { host: "127.0.0.1", port: 0 },
});

const browser = await chromium.launch({ headless: true });
try {
  await vite.listen();
  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const binaries: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith(".wasm")) binaries.push(path.split("/").at(-1) ?? path);
  });
  await page.goto(vite.resolvedUrls?.local[0] ?? "");

  const flagged = page.locator(".cm-lintRange.cm-spelling");
  await flagged.first().waitFor();
  // Math, comments, labels, references and citation keys are skipped.
  assert.deepEqual(await flagged.allTextContents(), ["sentense", "Texfolia"]);
  const grammar = page.locator(".cm-lintRange.cm-grammar");
  assert.deepEqual(await grammar.allTextContents(), ["an", "the the"]);
  // Only the slim Harper binary is fetched (the LaTeX linter WASM also loads).
  assert.deepEqual(
    binaries.filter((name) => name.includes("harper")),
    ["harper_wasm_slim_bg.wasm"],
  );

  // Hovering shows suggestions; choosing one replaces the word.
  await flagged.first().hover();
  const suggestion = page
    .locator(".cm-tooltip-lint .cm-spellingSuggestions button")
    .filter({ hasText: /^sentence$/ });
  await suggestion.click();
  assert.match(
    await page.evaluate(() => window.spellingTest.text()),
    /This sentence has a mistake/,
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".cm-lintRange.cm-spelling").length === 1,
  );

  // A grammar suggestion inside \emph{} keeps the markup.
  await page.mouse.move(0, 0);
  await grammar.last().hover();
  await page
    .locator(".cm-tooltip-lint .cm-spellingSuggestions button")
    .filter({ hasText: /^the$/ })
    .click();
  assert.match(
    await page.evaluate(() => window.spellingTest.text()),
    /This is an test of \\emph\{the\} checker\./,
  );
  await page.waitForFunction(
    () => document.querySelectorAll(".cm-lintRange.cm-grammar").length === 1,
  );

  // Add to dictionary clears the diagnostic without editing the source.
  await page.mouse.move(0, 0);
  await flagged.first().hover();
  await page
    .locator(".cm-tooltip-lint button", { hasText: "Add to dictionary" })
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll(".cm-lintRange.cm-spelling").length === 0,
  );
  assert.deepEqual(await page.evaluate(() => window.spellingTest.words()), [
    "Texfolia",
  ]);
  assert.deepEqual(errors, []);
  console.log("Spelling and grammar browser checks passed.");
} finally {
  await browser.close();
  await vite.close();
}
