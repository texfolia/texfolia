import { deepStrictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import type {
  Diagnostic,
  ParseConfigResult,
  RuleLevel,
} from "../../packages/latex/src/index.js";
import {
  decodePackedDiagnostics,
  decodePackedOffsetDiagnostics,
  rules as packageRules,
} from "../../packages/lint/src/node.js";

type Levels = Record<string, RuleLevel>;
type NativeDocument = {
  diagnostics(rules?: Levels, path?: string): Diagnostic[];
  syntaxDiagnostics(rules?: Levels, path?: string): Diagnostic[];
  offsetDiagnostics(rules?: Levels, path?: string): unknown[];
  offsetSyntaxDiagnostics(rules?: Levels, path?: string): unknown[];
  replace(from: number, to: number, text: Uint16Array): void;
};
type NativeBindings = {
  LatexDocument: new (text: Uint16Array) => NativeDocument;
  parseConfig(text: string, path?: string): ParseConfigResult;
  rules(): { code: string }[];
};
type WasmBindings = {
  default(options: { module_or_path: Uint8Array }): Promise<unknown>;
  rules(): string;
  parseConfig(text: string, path?: string): string;
  LatexDocument: new (text: Uint16Array) => {
    diagnostics(rules?: string, path?: string): string;
    syntaxDiagnostics(rules?: string, path?: string): string;
    offsetDiagnostics(rules?: string, path?: string): string;
    offsetSyntaxDiagnostics(rules?: string, path?: string): string;
    packDiagnostics(rules?: string, path?: string): number;
    packSyntaxDiagnostics(rules?: string, path?: string): number;
    packOffsetDiagnostics(rules?: string, path?: string): number;
    packOffsetSyntaxDiagnostics(rules?: string, path?: string): number;
    packedNumbers(): Uint32Array;
    packedStrings(): string;
    free(): void;
  };
};

// Cargo's own cdylib output, loaded in place so there is no copy to go stale.
const nativeLibrary =
  {
    darwin: "libtexfolia_node.dylib",
    win32: "texfolia_node.dll",
  }[process.platform as string] ?? "libtexfolia_node.so";
const native = { exports: {} as NativeBindings };
process.dlopen(
  native,
  resolve(
    process.env.TEXFOLIA_NATIVE_ADDON ?? join("target/debug", nativeLibrary),
  ),
);
const {
  LatexDocument,
  parseConfig: nativeConfig,
  rules: nativeRules,
} = native.exports;

const wasmDir = process.env.TEXFOLIA_WASM_DIR;
const wasm: WasmBindings | undefined = wasmDir
  ? await import(resolve(wasmDir, "texfolia_wasm.js"))
  : undefined;
if (wasm && wasmDir) {
  await wasm.default({
    module_or_path: readFileSync(resolve(wasmDir, "texfolia_wasm_bg.wasm")),
  });
}

deepStrictEqual(
  packageRules,
  nativeRules(),
  "@texfolia/lint rules metadata must match texfolia_core::RULES",
);
if (wasm) {
  deepStrictEqual(
    JSON.parse(wasm.rules()),
    nativeRules(),
    "WASM rules() must match native rules()",
  );
}

function compareNativeAndWasm(
  text: string,
  path: string,
  native: NativeDocument,
) {
  if (!wasm) return;
  const document = new wasm.LatexDocument(utf16(text));
  try {
    const expectedDiags = native.diagnostics(undefined, path);
    const expectedSyntax = native.syntaxDiagnostics(undefined, path);
    const expectedOffset = native.offsetDiagnostics(undefined, path);
    const expectedOffsetSyntax = native.offsetSyntaxDiagnostics(
      undefined,
      path,
    );
    deepStrictEqual(
      JSON.parse(document.diagnostics(undefined, path)),
      expectedDiags,
      `${path} diagnostics`,
    );
    deepStrictEqual(
      JSON.parse(document.syntaxDiagnostics(undefined, path)),
      expectedSyntax,
      `${path} syntaxDiagnostics`,
    );
    deepStrictEqual(
      JSON.parse(document.offsetDiagnostics(undefined, path)),
      expectedOffset,
      `${path} offsetDiagnostics`,
    );
    deepStrictEqual(
      JSON.parse(document.offsetSyntaxDiagnostics(undefined, path)),
      expectedOffsetSyntax,
      `${path} offsetSyntaxDiagnostics`,
    );
    const dCount = document.packDiagnostics(undefined, path);
    deepStrictEqual(
      dCount === 0
        ? []
        : decodePackedDiagnostics(
            dCount,
            document.packedNumbers(),
            document.packedStrings(),
            path,
          ),
      expectedDiags,
      `${path} packDiagnostics`,
    );
    const sCount = document.packSyntaxDiagnostics(undefined, path);
    deepStrictEqual(
      sCount === 0
        ? []
        : decodePackedDiagnostics(
            sCount,
            document.packedNumbers(),
            document.packedStrings(),
            path,
          ),
      expectedSyntax,
      `${path} packSyntaxDiagnostics`,
    );
    const oCount = document.packOffsetDiagnostics(undefined, path);
    deepStrictEqual(
      oCount === 0
        ? []
        : decodePackedOffsetDiagnostics(
            oCount,
            document.packedNumbers(),
            document.packedStrings(),
            path,
          ),
      expectedOffset,
      `${path} packOffsetDiagnostics`,
    );
    const osCount = document.packOffsetSyntaxDiagnostics(undefined, path);
    deepStrictEqual(
      osCount === 0
        ? []
        : decodePackedOffsetDiagnostics(
            osCount,
            document.packedNumbers(),
            document.packedStrings(),
            path,
          ),
      expectedOffsetSyntax,
      `${path} packOffsetSyntaxDiagnostics`,
    );
  } finally {
    document.free();
  }
}

function utf16(text: string): Uint16Array {
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; i++) units[i] = text.charCodeAt(i);
  return units;
}

function texFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return texFiles(path);
    return entry.isFile() && entry.name.endsWith(".tex") ? [path] : [];
  });
}

const scannerCases = [
  String.raw`\begin{itemize}
\end{enumerate}`,
  String.raw`\begin{document}
\begin{itemize}
\item a
\end{document}`,
  String.raw`\end{orphan}`,
  String.raw`\begin{verbatim}
no end`,
  String.raw`Hello \textbf{world`,
  "😀 }",
  "Café\r\n} a\r{",
  String.raw`Math $x + y`,
  String.raw`Math \(x\]`,
  String.raw`\(\text{3$\times$3}\) $a \mbox{b $c$}$ \[ \text{if $x$} \]
\begin{align}
  h = \left[ \begin{array}{c} a \\ b \end{array} \right] + \sqrt[3]{x} + [0, 1)
\end{align}`,
  String.raw`$a \text{b $c} d$`,
  String.raw`See Fig. \ref{first}; figure
\ref{second}, café \cite{a}, word \citep{b}, C...é.
Use... here, here..., and $x_{max} + sin(x) + x_log$. 𐐀...
\label{...}\cite[...]{name...} \def\macro#1{...} \[\text{x...}\]
\begin{tikzpicture}\node {Skip...};\end{tikzpicture}`,
  "% texfolia-ignore ellipsis\r\nwait...\r\n  another... %% texfolia-ignore ellipsis: quote",
  "% texfolia-ignore-start ellipsis\nUse...\n% texfolia-ignore-end\nLeave...",
  "% texfolia-ignore-start immmaginary, ellipsis: quote\nNo problems\n% texfolia-ignore-end",
  "% texfolia-ignore-file ellipsis, unmatched-math\nwait...\n",
  "% texfolia-ignore-start\n  % texfolia-ignore-start ellipsis\n...\n% texfolia-ignore-end\n...\n% texfolia-ignore-end",
  "",
];
const grammar = readFileSync(
  new URL(
    "../../packages/codemirror-lang-latex/test/cases.txt",
    import.meta.url,
  ),
  "utf8",
);
for (const testCase of grammar.split(/^# .*$/m).slice(1)) {
  const [source] = testCase.split(/^==>$/m);
  if (source !== undefined) scannerCases.push(source.trim());
}

for (const [i, text] of scannerCases.entries()) {
  const path = `case-${i + 1}.tex`;
  const native = new LatexDocument(utf16(text));
  compareNativeAndWasm(text, path, native);
}

const fixtures = join(import.meta.dir, "fixtures");
const corpus = process.env.TEXFOLIA_BENCH_CORPUS;
const files = [fixtures, ...(corpus ? [corpus] : [])].flatMap(texFiles);
const mismatches: string[] = [];
for (const file of files) {
  const path = relative(
    corpus && file.startsWith(corpus) ? corpus : fixtures,
    file,
  );
  const text = readFileSync(file, "utf8");
  const native = new LatexDocument(utf16(text));
  try {
    compareNativeAndWasm(text, path, native);
  } catch (error) {
    mismatches.push(path);
    console.error(error instanceof Error ? error.message : error);
  }
}
deepStrictEqual(
  mismatches,
  [],
  "Files with different native and WASM diagnostics",
);

const configCases = [
  "",
  '[fmt]\nwraplen = 100\ntabchar = "tab"\nformat-tables = true\nlists = ["steps"]\n[lint.rules]\nunmatched-brace = "off"\n',
  '[fmt]\nwrap = true\nwrapmin = 42.0\nwraplen = 0x80\nwrap-chars = [" ", "é"]\nverbatims = ["asm"]\nno-indent-envs = ["abstract"]\n',
  '[lint]\nrules = {}\n[fmt]\nwrap = true\ntabsize = 300\ncolour = "red"\n[unknown]\n',
  '[lint.rules]\nBad_Code = "error"\nunmatched-math = "loud"\n',
  '[fmt]\nwrap = 1\nwraplen = -5\nwrapmin = 0.1\ntabsize = 256\ntabchar = "a"\nlists = ["", 2]\nwrap-chars = ["😀", "ab"]\n',
  "lint.rules = false",
  "fmt = false\nfoo = []",
  'lint = { rules = { ellipsis = "info" } }',
  "[fmt]\nwrap = \n",
  "x = ???\n",
  "[broken\n",
  "[fmt]\nwrap=true\nwrap=false\n",
  "bad=[\n",
  "x=01\n",
  "x=[1 2]\n",
  "x=true xx\n",
  "x=9007199254740992\n",
  'x="unfinished\n',
  'x="unfinished',
  '[compile]\nmain = "chapters/thesis.tex"\nengine = "lualatex"\n[spelling]\nlanguage = "en-GB"\ngrammar = false\n',
  '[compile]\nmain = "/abs/../x.txt"\nengine = "tectonic"\nextra = 1\n[spelling]\nlanguage = "fr"\ngrammar = "yes"\n',
  "[compile]\nmain = 3\n[spelling]\nlanguage = 1\ndictionary = []\n",
  'compile = { main = "a\\\\b.tex" }\nspelling = false\n',
];
// The parser's own results are checked against fixtures by cargo test; here
// the bindings must return them unchanged.
if (wasm)
  for (const text of configCases)
    deepStrictEqual(
      nativeConfig(text, "a/texfolia.toml"),
      JSON.parse(wasm.parseConfig(text, "a/texfolia.toml")),
      text,
    );

console.log(
  `Matched native and WASM on ${scannerCases.length} scanner cases, ${files.length} .tex files, and ${configCases.length} config cases.`,
);
