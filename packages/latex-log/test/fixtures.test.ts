import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type LatexLogDiagnostic,
  parseLatexLog,
  projectFileResolver,
} from "../src/index.js";

// Transcripts of the hand-made documents next to them, from
// scripts/generate-fixtures.sh.
const fixtures = join(import.meta.dir, "fixtures");

function logs(fixture: string, extension = ".log") {
  return readdirSync(join(fixtures, fixture, "transcripts"))
    .filter((name) => name.endsWith(extension))
    .sort();
}

function parse(fixture: string, name: string, paths: string[]) {
  const log = readFileSync(
    join(fixtures, fixture, "transcripts", name),
    "utf8",
  );
  return parseLatexLog(log, {
    resolvePath: projectFileResolver(paths, { mainFile: "main.tex" }),
    mainFile: "main.tex",
  });
}

/** Leaves out what differs between engines: box sizes and font names. */
function comparable(diagnostics: LatexLogDiagnostic[]) {
  return diagnostics.map((diagnostic) => ({
    ...diagnostic,
    message: diagnostic.message
      .replace(/\([\d.]+pt too wide\)/, "(…pt too wide)")
      .replace(/(?:OT1\/cmr|TU\/lmr)\//g, "…/"),
  }));
}

/** The parts of a diagnostic Texfolia's Problems view shows. */
function located(diagnostics: LatexLogDiagnostic[]) {
  return diagnostics
    .filter((diagnostic) => diagnostic.path && diagnostic.line)
    .map(({ path, line, severity, kind }) => [path, line, severity, kind]);
}

const chapter =
  "chapters/a-chapter-with-a-deliberately-long-file-name-for-wrapping.tex";
const errorsPaths = ["main.tex", "chapters/results.tex", chapter];

describe("errors fixture", () => {
  const reference = parse("errors", "pdflatex.unwrapped.log", errorsPaths);

  // The chapter's fourth line leaves a "(" open in an error's context, which
  // must not hide that later problems are in results.tex.
  test("finds each problem at its file and line", () => {
    expect(located(reference)).toEqual([
      ["main.tex", 6, "warning", "undefined-reference"],
      ["main.tex", 6, "warning", "undefined-citation"],
      ["main.tex", 7, "warning", "undefined-reference"],
      [chapter, 2, "error", "error"],
      [chapter, 3, "error", "error"],
      [chapter, 4, "error", "error"],
      ["chapters/results.tex", 1, "error", "error"],
      ["chapters/results.tex", 1, "error", "error"],
      ["chapters/results.tex", 2, "warning", "bad-box"],
      ["chapters/results.tex", 2, "error", "error"],
      ["chapters/results.tex", 3, "error", "error"],
      ["chapters/results.tex", 3, "error", "error"],
      ["chapters/results.tex", 5, "error", "error"],
      ["chapters/results.tex", 7, "warning", "warning"],
      ["main.tex", 10, "error", "missing-file"],
      ["main.tex", 12, "warning", "bad-box"],
    ]);
  });

  test("keeps messages, context and continuation lines", () => {
    expect(reference).toContainEqual({
      severity: "error",
      kind: "error",
      source: "tex",
      message: "Undefined control sequence.",
      path: chapter,
      line: 2,
      context: "This uses \\undefinedmacro{} here.",
    });
    expect(reference).toContainEqual({
      severity: "warning",
      kind: "undefined-reference",
      source: "tex",
      message:
        "LaTeX Warning: Reference `fig:a-label-with-a-rather-long-name-and-non-ascii-café-naïve-über-text' on page 1 undefined on input line 7.",
      path: "main.tex",
      line: 7,
    });
    expect(reference).toContainEqual({
      severity: "warning",
      kind: "warning",
      source: "tex",
      message:
        "LaTeX Font Warning: Font shape `OT1/cmr/m/xx' undefined using `OT1/cmr/m/n' instead on input line 7.",
      path: "chapters/results.tex",
      line: 7,
    });
    expect(reference).toContainEqual({
      severity: "error",
      kind: "missing-file",
      source: "tex",
      message: "LaTeX Error: File `figures/nothere' not found.",
      path: "main.tex",
      line: 10,
      missing: "figures/nothere",
      context: "\\includegraphics{figures/nothere}",
    });
    expect(reference).toContainEqual({
      severity: "warning",
      kind: "bad-box",
      source: "tex",
      message:
        "Overfull \\hbox (249.05515pt too wide) in paragraph at lines 12--13",
      path: "main.tex",
      line: 12,
      endLine: 13,
    });
  });

  for (const name of logs("errors"))
    test(`${name} matches the unwrapped pdfLaTeX log`, () => {
      expect(comparable(parse("errors", name, errorsPaths))).toEqual(
        comparable(reference),
      );
    });
});

describe("missing-package fixture", () => {
  for (const name of logs("missing-package"))
    test(name, () => {
      expect(parse("missing-package", name, ["main.tex"])).toEqual([
        {
          severity: "error",
          kind: "missing-package",
          source: "tex",
          message: "LaTeX Error: File `thispackagedoesnotexist.sty' not found.",
          path: "main.tex",
          line: 4,
          missing: "thispackagedoesnotexist.sty",
        },
        {
          severity: "error",
          kind: "error",
          source: "tex",
          message: "Emergency stop.",
          path: "main.tex",
          line: 4,
          context: "\\begin{document}",
        },
      ]);
    });
});

describe("fonts fixture", () => {
  for (const name of logs("fonts").filter((name) => !name.startsWith("pdf")))
    test(name, () => {
      const diagnostics = parse("fonts", name, ["main.tex"]);
      expect(
        diagnostics.filter((diagnostic) => diagnostic.kind === "missing-font"),
      ).toEqual([
        expect.objectContaining({
          path: "main.tex",
          line: 4,
          package: "fontspec",
          missing: "NoSuchFontAnywhere",
        }),
        expect.objectContaining({
          path: "main.tex",
          line: 4,
          missing: "NoSuchFontAnywhere",
        }),
      ]);
      expect(diagnostics).toContainEqual(
        expect.objectContaining({
          kind: "missing-character",
          message: expect.stringContaining("There is no ☃"),
        }),
      );
    });

  // fontspec stops in its own file, which isn't the project's.
  for (const name of logs("fonts").filter((name) => name.startsWith("pdf")))
    test(name, () => {
      const [first] = parse("fonts", name, ["main.tex"]);
      expect(first).toMatchObject({
        severity: "error",
        package: "fontspec",
        message: expect.stringContaining(
          "requires either XeTeX or LuaTeX. You must change your typesetting engine",
        ),
      });
      expect(first?.path).toBeUndefined();
    });
});

describe("bibliography fixtures", () => {
  for (const name of logs("bibtex", ".blg"))
    test(`bibtex ${name}`, () => {
      expect(parse("bibtex", name, ["main.tex", "refs.bib"])).toEqual([
        {
          severity: "error",
          kind: "error",
          source: "bibtex",
          message: "I was expecting a `,' or a `}'",
          path: "refs.bib",
          line: 15,
        },
        {
          severity: "warning",
          kind: "undefined-citation",
          source: "bibtex",
          message: 'I didn\'t find a database entry for "missingkey"',
        },
        {
          severity: "warning",
          kind: "warning",
          source: "bibtex",
          message: "empty journal in broken",
        },
      ]);
    });

  for (const name of logs("biber", ".blg"))
    test(`biber ${name}`, () => {
      expect(parse("biber", name, ["main.tex", "refs.bib"])).toEqual([
        {
          severity: "error",
          kind: "error",
          source: "biber",
          message:
            'BibTeX subsystem: refs.bib, line 15, syntax error: found "author", expected ","',
          path: "refs.bib",
          line: 15,
        },
      ]);
    });

  for (const fixture of ["bibtex", "biber"])
    for (const name of logs(fixture))
      test(`${fixture} ${name} reports the undefined citation`, () => {
        expect(parse(fixture, name, ["main.tex", "refs.bib"])).toContainEqual(
          expect.objectContaining({
            kind: "undefined-citation",
            path: "main.tex",
            message: expect.stringContaining("missingkey"),
          }),
        );
      });
});
