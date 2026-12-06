import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

import {
  chromium,
  firefox,
  webkit,
} from "../../apps/web/node_modules/playwright/index.mjs";

const out = resolve(process.env.TEXFOLIA_WASM_DIR ?? "packages/lint/src/wasm");
const moduleText = readFileSync(resolve(out, "texfolia_wasm.js"), "utf8");
const wasmBuffer = readFileSync(resolve(out, "texfolia_wasm_bg.wasm"));
const wasmBytes = [...wasmBuffer];

const gzipKb = (gzipSync(wasmBuffer, { level: 9 }).length / 1024).toFixed(1);
const brotliKb = (
  brotliCompressSync(wasmBuffer, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length / 1024
).toFixed(1);
console.log(
  `WASM size (${out}): ${(wasmBuffer.length / 1024).toFixed(1)} KB raw, ${gzipKb} KB gzip, ${brotliKb} KB brotli`,
);

const engines = { chromium, firefox, webkit } as const;
type EngineName = keyof typeof engines;

const wsEndpoint = process.env.PLAYWRIGHT_WS_ENDPOINT;
const requested = (
  process.env.PLAYWRIGHT_BROWSERS ??
  (wsEndpoint ? "chromium,firefox,webkit" : "chromium")
)
  .split(",")
  .map((name) => name.trim())
  .filter((name): name is EngineName => name in engines);

for (const name of requested) {
  const engine = engines[name];
  const browser = wsEndpoint
    ? await engine.connect(wsEndpoint)
    : await engine.launch({
        executablePath:
          name === "chromium"
            ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
            : undefined,
      });
  try {
    const page = await browser.newPage();
    const results = await page.evaluate(
      async ({ moduleText, wasmBytes }) => {
        const url = URL.createObjectURL(
          new Blob([moduleText], { type: "text/javascript" }),
        );
        const {
          default: init,
          LatexDocument,
          rules: wasmRules,
        } = await import(url);
        URL.revokeObjectURL(url);
        await init({ module_or_path: Uint8Array.from(wasmBytes) });
        const ruleList = JSON.parse(wasmRules()) as { code: string }[];

        const paragraph = String.raw`An ordinary paragraph discusses \textit{interpolation} and Fourier analysis.
The function $f(x)=\sin(x)$ is periodic and bounded. We can combine it with
\(g(x)=x^2\) to test the parser across lines, and compare the two in an
\begin{equation}
  \int_0^{2\pi} f(x)\,dx = 0 .
\end{equation}
The next paragraph introduces a different example with its own notation.

`;
        const text = paragraph.repeat(Math.ceil(730_000 / paragraph.length));
        const source = new Uint16Array(text.length);
        for (let i = 0; i < source.length; i++) source[i] = text.charCodeAt(i);
        const index =
          Math.floor(text.length / 2 / paragraph.length) * paragraph.length +
          15;
        const original = source.slice(index, index + 3);
        const ellipsis = Uint16Array.of(46, 46, 46);
        const math = Uint16Array.of(92, 40, 32);
        const session = new LatexDocument(source);

        function verify(
          doc: InstanceType<typeof LatexDocument>,
          code?: string,
        ) {
          const count = doc.packOffsetDiagnostics();
          if (count !== (code ? 1 : 0)) {
            throw new Error(
              `Unexpected diagnostic count ${count} for ${code ?? "the original"}`,
            );
          }
          if (count > 0) {
            const numbers = doc.packedNumbers();
            const strings = doc.packedStrings();
            const codeId = numbers[1]!;
            const foundCode =
              codeId === 0xffff_ffff
                ? strings.slice(0, numbers[2])
                : ruleList[codeId]?.code;
            if (foundCode !== code) {
              throw new Error(
                `Unexpected diagnostic code ${foundCode} for ${code}`,
              );
            }
          }
        }

        function full() {
          const document = new LatexDocument(source);
          verify(document);
          document.free();
        }

        function edit(replacement: Uint16Array, code: string) {
          session.replace(index, index + 3, replacement);
          verify(session, code);
          const scanned = session.scannedUnits();
          session.replace(index, index + 3, original);
          verify(session);
          return Math.max(scanned, session.scannedUnits());
        }

        // Open math in prose after the last delimiter, so the blank line is
        // what lets the scanner recover.
        const mathOffset =
          index - 15 + paragraph.indexOf("paragraph introduces");
        const originalMath = source.slice(mathOffset, mathOffset + 3);
        function paragraphEdit() {
          session.replace(mathOffset, mathOffset + 3, math);
          verify(session, "unmatched-math");
          const scanned = session.scannedUnits();
          session.replace(mathOffset, mathOffset + 3, originalMath);
          verify(session);
          return Math.max(scanned, session.scannedUnits());
        }

        for (let round = 0; round < 5; round++) {
          full();
          edit(ellipsis, "ellipsis");
          paragraphEdit();
        }
        const fullSamples = [];
        const editSamples = [];
        const recoverySamples = [];
        let scanned = 0;
        for (let round = 0; round < 9; round++) {
          let start = performance.now();
          full();
          fullSamples.push(performance.now() - start);

          // Firefox and WebKit round performance.now() to 1 ms, so batch 64 edits per sample.
          start = performance.now();
          for (let editIndex = 0; editIndex < 32; editIndex++) {
            scanned = Math.max(scanned, edit(ellipsis, "ellipsis"));
          }
          editSamples.push((performance.now() - start) / 64);

          start = performance.now();
          for (let editIndex = 0; editIndex < 32; editIndex++) {
            scanned = Math.max(scanned, paragraphEdit());
          }
          recoverySamples.push((performance.now() - start) / 64);
        }
        session.free();
        return {
          fullSamples,
          editSamples,
          recoverySamples,
          scanned,
          units: text.length,
        };
      },
      { moduleText, wasmBytes },
    );
    const report = (label: string, values: number[]) => {
      const ordered = values.toSorted((a, b) => a - b);
      const median = ordered[Math.floor(ordered.length / 2)] ?? Infinity;
      console.log(
        `  ${label}: ${median.toFixed(3)} ms median (${ordered[0]?.toFixed(3)}–${ordered.at(-1)?.toFixed(3)} ms, ${ordered.length} samples)`,
      );
      return median;
    };
    console.log(
      `${name} ${browser.version()}, ${results.units} UTF-16 units, at most ${results.scanned} scanned units per edit`,
    );
    const full = report("Full scan and diagnostics", results.fullSamples);
    const edit = report("Edit and diagnostics", results.editSamples);
    const recovery = report(
      "Unclosed inline math edit and diagnostics",
      results.recoverySamples,
    );
    if (
      full > 35 ||
      Math.max(edit, recovery) > Math.min(2, full / 4) ||
      results.scanned > 5_000
    ) {
      throw new Error(
        `Rust/WASM lint exceeded its latency or scanned-unit budget in ${name}`,
      );
    }
  } finally {
    await browser.close();
  }
}
