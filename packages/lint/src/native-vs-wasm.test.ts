// `@texfolia/lint` ships the Rust core as WebAssembly, checked in at `src/wasm`.
// These tests run that file and a native build of the same core on the same
// input, and fail when the file is out of date or its bindings change a result.
// Turbo builds the native library first: `bun run test --filter=@texfolia/lint`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import type { Diagnostic, ParseConfigResult } from "@texfolia/latex";

import {
  decodePackedDiagnostics,
  decodePackedOffsetDiagnostics,
  type OffsetDiagnostic,
  rules,
} from "./node.js";
import * as wasm from "./wasm/texfolia_wasm.js";

type NativeDocument = {
  diagnostics(rules?: undefined, path?: string): Diagnostic[];
  syntaxDiagnostics(rules?: undefined, path?: string): Diagnostic[];
  offsetDiagnostics(rules?: undefined, path?: string): OffsetDiagnostic[];
  offsetSyntaxDiagnostics(rules?: undefined, path?: string): OffsetDiagnostic[];
};
type NativeBindings = {
  LatexDocument: new (text: Uint16Array) => NativeDocument;
  parseConfig(text: string, path?: string): ParseConfigResult;
  rules(): { code: string }[];
};

const root = join(import.meta.dir, "../../..");
// Cargo's own output, loaded in place so there is no copy to go stale.
const nativeLibrary =
  {
    darwin: "libtexfolia_node.dylib",
    win32: "texfolia_node.dll",
  }[process.platform as string] ?? "libtexfolia_node.so";
const nativeModule = { exports: {} as NativeBindings };
process.dlopen(nativeModule, join(root, "target/debug", nativeLibrary));
const native = nativeModule.exports;

wasm.initSync({
  module: readFileSync(join(import.meta.dir, "wasm/texfolia_wasm_bg.wasm")),
});

const utf16 = (text: string) =>
  Uint16Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));

const methods = [
  ["diagnostics", "packDiagnostics", decodePackedDiagnostics],
  ["syntaxDiagnostics", "packSyntaxDiagnostics", decodePackedDiagnostics],
  ["offsetDiagnostics", "packOffsetDiagnostics", decodePackedOffsetDiagnostics],
  [
    "offsetSyntaxDiagnostics",
    "packOffsetSyntaxDiagnostics",
    decodePackedOffsetDiagnostics,
  ],
] as const;

function expectSameProblems(text: string, path: string) {
  const nativeDocument = new native.LatexDocument(utf16(text));
  const document = new wasm.LatexDocument(utf16(text));
  try {
    for (const [method, pack, decode] of methods) {
      const expected: unknown[] = nativeDocument[method](undefined, path);
      const actual: unknown = JSON.parse(document[method](undefined, path));
      expect(actual, method).toStrictEqual(expected);

      const count = document[pack](undefined, path);
      // With no problems, the buffers still hold the previous call's.
      const packed: unknown[] =
        count === 0
          ? []
          : decode(
              count,
              document.packedNumbers(),
              document.packedStrings(),
              path,
            );
      expect(packed, pack).toStrictEqual(expected);
    }
  } finally {
    document.free();
  }
}

function texFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return texFiles(path);
    return entry.isFile() && entry.name.endsWith(".tex") ? [path] : [];
  });
}

const snippets = [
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
const grammarCases = readFileSync(
  join(root, "packages/codemirror-lang-latex/test/cases.txt"),
  "utf8",
);
for (const grammarCase of grammarCases.split(/^# .*$/m).slice(1)) {
  const [source] = grammarCase.split(/^==>$/m);
  if (source !== undefined) snippets.push(source.trim());
}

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

// The fixtures are preambles from William George Underwood's theses, in tex-fmt
// v0.5.7 (MIT, see fixtures/LICENSE). Set `TEXFOLIA_BENCH_CORPUS` to a directory
// to check every `.tex` file in it too.
const directories = [
  join(import.meta.dir, "../test/fixtures"),
  process.env.TEXFOLIA_BENCH_CORPUS,
].filter((directory) => directory !== undefined);

describe("the WebAssembly build matches the native build", () => {
  test("rules", () => {
    const expected: unknown[] = native.rules();
    expect(JSON.parse(wasm.rules())).toStrictEqual(expected);
    expect<unknown>(rules).toStrictEqual(expected);
  });

  for (const [i, text] of snippets.entries())
    test(`problems in snippet ${i + 1}`, () => {
      expectSameProblems(text, `snippet-${i + 1}.tex`);
    });

  for (const directory of directories)
    for (const file of texFiles(directory)) {
      const path = relative(directory, file);
      test(`problems in ${path}`, () => {
        expectSameProblems(readFileSync(file, "utf8"), path);
      });
    }

  // cargo test checks the parser's own results against fixtures.
  for (const [i, text] of configCases.entries())
    test(`texfolia.toml ${i + 1}`, () => {
      const path = "a/texfolia.toml";
      expect(JSON.parse(wasm.parseConfig(text, path))).toStrictEqual(
        native.parseConfig(text, path),
      );
    });
});
