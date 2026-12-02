import assert from "node:assert/strict";
import { test } from "node:test";

import { applyFixes } from "@texfolia/latex";

import {
  analyzeProject,
  scanFile,
  unknownCitationKey,
  unusedImagePath,
} from "../src/analysis";

function analyze(files: Record<string, string>) {
  const scanned = new Map(
    Object.entries(files).map(([path, text]) => [path, scanFile(path, text)]),
  );
  return analyzeProject(scanned, Object.keys(files), {});
}

test("warns about duplicate keys across .bib files, without case", () => {
  const { problems, citations } = analyze({
    "main.tex": "\\cite{knuth1984}",
    "a.bib": "@book{knuth1984,\n}\n",
    "b.bib": "\n\n@book{Knuth1984,\n}\n@book{knuth1984,\n}\n",
  });
  assert.deepEqual(citations, ["Knuth1984", "knuth1984"]);
  assert.deepEqual(
    problems
      .filter(({ message }) => message.startsWith("Duplicate"))
      .map(({ path, line, message }) => ({ path, line, message })),
    [
      {
        path: "b.bib",
        line: 3,
        message:
          "Duplicate bibliography key “Knuth1984” (first defined in a.bib, line 1)",
      },
      {
        path: "b.bib",
        line: 5,
        message:
          "Duplicate bibliography key “knuth1984” (first defined in a.bib, line 1)",
      },
    ],
  );
});

test("reports undefined citations with suggestions as fixes", () => {
  const doc = "See \\cite{knuht1984, lamport1994, missing}.";
  const { problems } = analyze({
    "main.tex": doc,
    "refs.bib": "@book{knuth1984,\n}\n@book{lamport1994,\n}\n",
  });
  assert.deepEqual(
    problems.map((problem) => ({
      code: problem.code,
      message: problem.message,
      key: unknownCitationKey(problem),
      fixes: problem.fixes?.map(({ title, safe }) => ({ title, safe })),
    })),
    [
      {
        code: "unknown-citation",
        message: "Unknown citation “knuht1984”",
        key: "knuht1984",
        fixes: [{ title: "Use “knuth1984”", safe: undefined }],
      },
      {
        code: "unknown-citation",
        message: "Unknown citation “missing”",
        key: "missing",
        fixes: undefined,
      },
      {
        code: "unused-bib-entry",
        message: "Unused bibliography entry “knuth1984”",
        key: undefined,
        fixes: undefined,
      },
    ],
  );
  const [typo] = problems;
  assert.deepEqual(
    typo && { line: typo.line, column: typo.column, endColumn: typo.endColumn },
    { line: 1, column: 11, endColumn: 20 },
  );
  // The suggestions are guesses, so only an unsafe fix applies one.
  assert.equal(applyFixes(doc, problems).applied, 0);
  assert.equal(
    applyFixes(doc, problems, { unsafe: true }).output,
    "See \\cite{knuth1984, lamport1994, missing}.",
  );
});

test("reports problems in the shared diagnostic format", () => {
  const { problems } = analyze({
    "main.tex": "\\ref{nowhere}\n\\input{chapters/missing}",
  });
  assert.deepEqual(problems, [
    {
      source: "project",
      code: "undefined-label",
      severity: "warning",
      message: "Undefined label “nowhere”",
      path: "main.tex",
      line: 1,
      column: 6,
      endLine: 1,
      endColumn: 13,
    },
    {
      source: "project",
      code: "missing-file",
      severity: "warning",
      message: "Project file “chapters/missing” was not found",
      path: "main.tex",
      line: 2,
      column: 8,
      endLine: 2,
      endColumn: 24,
    },
  ]);
});

test("reports unused image assets as info problems", () => {
  const { problems } = analyze({
    "main.tex": "\\includegraphics{figures/used.png}",
    "figures/used.png": "",
    "figures/orphan.png": "",
    "notes.txt": "plain text",
  });
  assert.deepEqual(problems.map(unusedImagePath), ["figures/orphan.png"]);
  assert.deepEqual(problems, [
    {
      source: "project",
      code: "unused-image",
      severity: "info",
      message: "Unused image “figures/orphan.png”",
      path: "figures/orphan.png",
      line: 1,
    },
  ]);
});

test("honors \\graphicspath and extensionless \\includegraphics targets", () => {
  const { problems } = analyze({
    "main.tex": [
      "\\graphicspath{{figures/}{./images/}}",
      "\\includegraphics{plot}",
      "\\includegraphics{photo.jpg}",
      "\\input{chapters/intro}",
    ].join("\n"),
    "chapters/intro.tex": "\\includegraphics{../assets/diagram}",
    "figures/plot.png": "",
    "images/photo.jpg": "",
    "assets/diagram.svg": "",
    "figures/unused.webp": "",
  });
  assert.deepEqual(problems, [
    {
      source: "project",
      code: "unused-image",
      severity: "info",
      message: "Unused image “figures/unused.webp”",
      path: "figures/unused.webp",
      line: 1,
    },
  ]);
});

test("ignores commented-out \\graphicspath and \\includegraphics", () => {
  const { problems } = analyze({
    "main.tex": [
      "% \\graphicspath{{figures/}}",
      "% \\includegraphics{figures/a.png}",
    ].join("\n"),
    "figures/a.png": "",
  });
  assert.deepEqual(problems, [
    {
      source: "project",
      code: "unused-image",
      severity: "info",
      message: "Unused image “figures/a.png”",
      path: "figures/a.png",
      line: 1,
    },
  ]);
});
