import { describe, expect, test } from "bun:test";

import { hintFor, parseLatexLog, projectFileResolver } from "../src/index.js";

const lines = (...text: string[]) => text.join("\n");

describe("parseLatexLog", () => {
  test("tracks the open file through nested and closed files", () => {
    const log = lines(
      "(./main.tex (/usr/share/texmf/tex/latex/base/article.cls",
      "Document Class: article 2024/06/29 v1.4n Standard LaTeX document class",
      "(/usr/share/texmf/tex/latex/base/size10.clo)) (./main.aux)",
      "(./sections/intro.tex",
      "LaTeX Warning: Reference `a' on page 1 undefined on input line 3.",
      ")",
      "LaTeX Warning: Reference `b' on page 1 undefined on input line 9.",
      ")",
    );
    expect(parseLatexLog(log).map(({ path, line }) => [path, line])).toEqual([
      ["sections/intro.tex", 3],
      ["main.tex", 9],
    ]);
  });

  test("reports paths through the resolver", () => {
    const log = lines(
      "(./main.tex (/usr/share/texmf/tex/latex/foo/foo.sty",
      "Package foo Warning: Something odd on input line 12.",
      ")",
      "LaTeX Warning: Reference `b' on page 1 undefined on input line 9.",
      ")",
    );
    const diagnostics = parseLatexLog(log, {
      resolvePath: projectFileResolver(["main.tex"]),
    });
    expect(diagnostics.map(({ path, line }) => [path, line])).toEqual([
      [undefined, 12],
      ["main.tex", 9],
    ]);
    expect(diagnostics[0]?.package).toBe("foo");
  });

  test("uses the main file when the log's start is cut off", () => {
    const log = lines(
      "ers) ) )",
      "! Undefined control sequence.",
      "l.42 \\foo",
      "          ",
    );
    expect(parseLatexLog(log, { mainFile: "main.tex" })).toEqual([
      {
        severity: "error",
        kind: "error",
        source: "tex",
        message: "Undefined control sequence.",
        path: "main.tex",
        line: 42,
        context: "\\foo",
      },
    ]);
  });

  test("skips document text in error context and box contents", () => {
    const log = lines(
      "(./main.tex (./a.tex",
      "! Undefined control sequence.",
      "<argument> (unbalanced \\foo",
      "                          ",
      "l.3 \\section{(unbalanced \\foo}",
      "                              ",
      "",
      "Overfull \\hbox (1.0pt too wide) in paragraph at lines 5--6",
      "[]\\OT1/cmr/m/n/10 text (with a paren",
      "",
      ")",
      "LaTeX Warning: Reference `b' on page 1 undefined on input line 9.",
    );
    expect(parseLatexLog(log).map(({ path, line }) => [path, line])).toEqual([
      ["a.tex", 3],
      ["a.tex", 5],
      ["main.tex", 9],
    ]);
  });

  test("joins continuation lines and finds their line number", () => {
    const log = lines(
      "(./main.tex",
      "Package hyperref Warning: Token not allowed in a PDF string (Unicode):",
      "(hyperref)                removing `\\textbf' on input line 7.",
      "",
    );
    expect(parseLatexLog(log)).toEqual([
      {
        severity: "warning",
        kind: "warning",
        source: "tex",
        message:
          "Package hyperref Warning: Token not allowed in a PDF string (Unicode): removing `\\textbf' on input line 7.",
        path: "main.tex",
        line: 7,
        package: "hyperref",
      },
    ]);
  });

  test("unwraps lines TeX broke at 79 columns", () => {
    const message =
      "LaTeX Warning: Reference `a-very-long-label-name-that-goes-past-the-end' on page 1 undefined on input line 4.";
    const wrapped = [message.slice(0, 79), message.slice(79)];
    expect(
      parseLatexLog(lines("(./main.tex", ...wrapped, ")"))[0]?.message,
    ).toBe(message);
    // Unless told otherwise.
    expect(
      parseLatexLog(lines("(./main.tex", ...wrapped, ")"), {
        lineWidth: false,
      })[0]?.message,
    ).toBe(wrapped[0]);
  });

  test("leaves logs with longer lines as they are", () => {
    const long = `LaTeX Warning: Reference \`${"x".repeat(80)}' on page 1 undefined on input line 4.`;
    const exact = `Package foo Warning: ${"y".repeat(58)}`;
    expect(exact).toHaveLength(79);
    const diagnostics = parseLatexLog(
      lines("(./main.tex", long, exact, "Package foo Warning: next", ")"),
    );
    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      long,
      exact,
      "Package foo Warning: next",
    ]);
  });

  test("reads Windows line endings", () => {
    const log =
      "(./main.tex\r\n! Missing $ inserted.\r\nl.3 x_\r\n      1\r\n)";
    expect(parseLatexLog(log)[0]).toMatchObject({ line: 3, context: "x_1" });
  });

  test("removes duplicates from the console and the transcript", () => {
    const error = lines(
      "./main.tex:3: Undefined control sequence.",
      "l.3 \\foo",
      "",
    );
    expect(parseLatexLog(lines(error, error))).toHaveLength(1);
  });

  test("reports missing input files but not auxiliary ones", () => {
    const log = lines(
      "(./main.tex",
      "No file main.toc.",
      "No file chapter.tex.",
      ")",
    );
    expect(parseLatexLog(log)).toEqual([
      {
        severity: "warning",
        kind: "missing-file",
        source: "tex",
        message: "No file chapter.tex.",
        path: "main.tex",
        missing: "chapter.tex",
      },
    ]);
  });

  test("ignores pdfTeX's closing remark", () => {
    const log = lines(
      "(./main.tex",
      "./main.tex:4: Emergency stop.",
      "l.4 \\begin",
      "          {document}",
      "!  ==> Fatal error occurred, no output PDF file produced!",
    );
    expect(parseLatexLog(log).map((d) => d.message)).toEqual([
      "Emergency stop.",
    ]);
  });

  test("reads BibTeX warnings with a location", () => {
    const log = lines(
      'Warning--string name "jan" is undefined',
      "--line 4 of file refs.bib",
      "Repeated entry---line 9 of file refs.bib",
      " : @article{knuth",
      " :              ,",
      "I'm skipping whatever remains of this entry",
      "I couldn't open database file nothere.bib",
    );
    expect(parseLatexLog(log)).toEqual([
      {
        severity: "warning",
        kind: "warning",
        source: "bibtex",
        message: 'string name "jan" is undefined',
        path: "refs.bib",
        line: 4,
      },
      {
        severity: "error",
        kind: "error",
        source: "bibtex",
        message: "Repeated entry",
        path: "refs.bib",
        line: 9,
      },
      {
        severity: "error",
        kind: "missing-file",
        source: "bibtex",
        message: "I couldn't open database file nothere.bib",
        missing: "nothere.bib",
      },
    ]);
  });

  test("reads Biber's console output", () => {
    const log = lines(
      "INFO - Found BibTeX data source 'refs.bib'",
      "WARN - Datamodel: Entry 'x' (refs.bib): Invalid field 'publisher' for entrytype 'article'",
      "WARN - I didn't find a database entry for 'nothere' (section 0)",
    );
    expect(parseLatexLog(log)).toEqual([
      {
        severity: "warning",
        kind: "warning",
        source: "biber",
        message:
          "Datamodel: Entry 'x' (refs.bib): Invalid field 'publisher' for entrytype 'article'",
        path: "refs.bib",
      },
      {
        severity: "warning",
        kind: "undefined-citation",
        source: "biber",
        message: "I didn't find a database entry for 'nothere' (section 0)",
      },
    ]);
  });

  test("adds hints when asked", () => {
    const log = lines("./main.tex:3: Missing $ inserted.", "l.3 x_", "      1");
    expect(parseLatexLog(log)[0]?.hint).toBeUndefined();
    expect(parseLatexLog(log, { hints: true })[0]?.hint).toBe(
      hintFor("Missing $ inserted."),
    );
  });
});

describe("hintFor", () => {
  test.each([
    "Undefined control sequence.",
    "Missing $ inserted.",
    "LaTeX Error: Environment foo undefined.",
    "LaTeX Error: File `foo.sty' not found.",
    "Misplaced alignment tab character &.",
  ])("explains %s", (message) => {
    expect(hintFor(message)).toBeString();
  });

  test("has nothing for unknown messages", () => {
    expect(hintFor("Something else")).toBeUndefined();
  });
});

describe("projectFileResolver", () => {
  const resolve = projectFileResolver(
    [
      "thesis/main.tex",
      "thesis/chapters/intro.tex",
      "notes.tex",
      "a/x.tex",
      "b/x.tex",
    ],
    { mainFile: "thesis/main.tex" },
  );

  test("resolves paths relative to the main file's folder", () => {
    expect(resolve("./chapters/intro.tex")).toBe("thesis/chapters/intro.tex");
    expect(resolve("../notes.tex")).toBe("notes.tex");
    expect(resolve('"./chapters/intro.tex"')).toBe("thesis/chapters/intro.tex");
  });

  test("resolves absolute paths in a build folder", () => {
    expect(resolve("/tmp/build/source/thesis/chapters/intro.tex")).toBe(
      "thesis/chapters/intro.tex",
    );
  });

  test("resolves paths without an extension when only one file matches", () => {
    expect(resolve("chapters/intro")).toBe("thesis/chapters/intro.tex");
    expect(resolve("/build/a/x")).toBe("a/x.tex");
  });

  test("rejects files outside the project", () => {
    expect(
      resolve("/usr/share/texmf/tex/latex/base/article.cls"),
    ).toBeUndefined();
    expect(resolve("../../etc/passwd")).toBeUndefined();
  });
});
