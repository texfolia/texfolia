import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { diagnosticSchema } from "@texfolia/latex";
import schema from "@texfolia/latex/schemas/texfolia.schema.json";
import * as v from "valibot";

import * as browser from "./browser.js";
import {
  createAnalysisDocument,
  createLintDocument,
  fix,
  lint,
  type LintOptions,
  lintSpliced,
  parseConfig,
  rules,
  unknownRules,
} from "./node.js";
import { ruleSchemaProperties } from "./schema-rules.js";

/** The codes reported for `text`, as `code@line:column`. */
function found(text: string, options?: LintOptions) {
  return lint(text, options).map(
    (diagnostic) =>
      `${diagnostic.code}@${diagnostic.line}:${diagnostic.column}`,
  );
}

const codes = (text: string, options?: LintOptions) =>
  lint(text, options).map((diagnostic) => diagnostic.code);

const fixed = (text: string, unsafe = false) => fix(text, { unsafe }).output;

describe("rules", () => {
  test("every rule has a unique kebab-case code and a description", () => {
    const seen = new Set<string>();
    for (const rule of rules) {
      expect(rule.code).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(seen.has(rule.code)).toBe(false);

      seen.add(rule.code);

      expect(rule.description.length).toBeGreaterThan(20);
    }
  });

  test("diagnostics match the shared schema and carry the rule's level", () => {
    const diagnostics = lint("\\begin{itemize}\nWait...\n", { path: "a.tex" });
    for (const diagnostic of diagnostics)
      expect(v.is(diagnosticSchema, diagnostic)).toBe(true);

    expect(
      diagnostics.map(({ source, code, severity }) => [source, code, severity]),
    ).toEqual([
      ["syntax", "unmatched-environment", "error"],
      ["lint", "ellipsis", "warning"],
    ]);
  });
});

describe("config", () => {
  test("[lint.rules] turns rules off, changes levels and turns on pedantic ones", () => {
    const text = "Wait... pages 10-20 and \\begin{x}";

    expect(codes(text)).toEqual(["ellipsis", "unmatched-environment"]);

    const { config } = parseConfig(
      '[lint.rules]\nellipsis = "off"\nunmatched-environment = "warning"\nnumber-range-dash = "info"\n',
    );
    const diagnostics = lint(text, { rules: config!.lint!.rules });

    expect(
      diagnostics.map(({ code, severity }) => `${code}:${severity}`),
    ).toEqual(["number-range-dash:info", "unmatched-environment:warning"]);
  });

  test("unknownRules lists codes no rule has", () => {
    expect(unknownRules({ ellipsis: "off", elipsis: "off" })).toEqual([
      "elipsis",
    ]);
    expect(unknownRules(undefined)).toEqual([]);
  });
});

describe("skipped regions", () => {
  test("comments, verbatim, math, URLs, labels and code environments aren't prose", () => {
    const text = [
      "% Wait... e.g. this",
      "\\verb|Wait...| \\url{https://a.b/c...d} \\label{a...b}",
      "\\begin{verbatim}",
      'Wait... "quoted"',
      "\\end{verbatim}",
      "\\begin{tikzpicture} \\node {Wait...}; \\end{tikzpicture}",
      "\\begin{tabular}{|c|} a \\end{tabular}",
    ].join("\n");

    expect(codes(text)).toEqual([]);
  });
});

describe("command-space", () => {
  test("finds text macros followed by a space, and adds {}", () => {
    expect(found("\\LaTeX is fun")).toEqual(["command-space@1:1"]);
    expect(fixed("\\LaTeX is and \\today\nwe")).toBe(
      "\\LaTeX{} is and \\today{}\nwe",
    );
  });

  test("leaves macros ended by {}, \\ or punctuation", () => {
    expect(
      codes("\\LaTeX{} is \\LaTeX\\ is \\TeX. \\LaTeX, $\\dots x$"),
    ).toEqual([]);
  });
});

describe("nonbreaking-space", () => {
  test("finds a space before \\ref and \\cite after a word", () => {
    expect(found("see figure \\ref{a} and \\cite{b}")).toEqual([
      "nonbreaking-space@1:11",
      "nonbreaking-space@1:23",
    ]);
    expect(fixed("Figure\n\\ref{a}")).toBe("Figure~\\ref{a}");
  });

  test("leaves ~, sentence starts, commands and \\cref alone", () => {
    expect(
      codes(
        "Figure~\\ref{a}. \\ref{b} \\foo \\ref{c}\n\n\\cite{d} see \\cref{e}",
      ),
    ).toEqual([]);
  });
});

describe("footnote-space", () => {
  test("removes the space before \\footnote, keeping line breaks with %", () => {
    expect(found("word \\footnote{x}")).toEqual(["footnote-space@1:5"]);
    expect(fixed("word \\footnote{x}")).toBe("word\\footnote{x}");
    expect(fixed("word.\n  \\footnote{x}")).toBe("word.%\n  \\footnote{x}");
  });
});

describe("ellipsis", () => {
  test("finds three periods in text and uses \\dots", () => {
    expect(fixed("Wait... and so...")).toBe("Wait\\dots{} and so\\dots");
    expect(fixed("a...b, c...,")).toBe("a\\dots{}b, c\\dots,");
  });

  test("leaves longer runs and math alone", () => {
    expect(codes("Wait.... $1,\\ldots,n$")).toEqual([]);
  });
});

describe("abbreviation-spacing", () => {
  test("uses a control space after abbreviations", () => {
    expect(fixed("e.g. this, i.e. that, cf. Smith")).toBe(
      "e.g.\\ this, i.e.\\ that, cf.\\ Smith",
    );
    expect(fixed("e.g.\n  this")).toBe("e.g.\\\n  this");
  });

  test("leaves sentence ends, commas, ~ and \\frenchspacing alone", () => {
    expect(
      codes("and etc. Then. Smith et al. Then. e.g., this e.g.~this"),
    ).toEqual([]);
    expect(codes("and etc. and more")).toEqual(["abbreviation-spacing"]);
    expect(codes("\\frenchspacing e.g. this")).toEqual([]);
  });
});

describe("space-before-punctuation", () => {
  test("removes a space before a comma or period", () => {
    expect(fixed("word , and word .")).toBe("word, and word.");
  });

  test("leaves French spacing, decimals and ellipses", () => {
    expect(codes("Quoi ? Oui ! a : b ; c .5 and so ...")).toEqual(["ellipsis"]);
  });
});

describe("space-around-tie", () => {
  test("removes spaces next to ~", () => {
    expect(fixed("Figure ~\\ref{a} and A~ B")).toBe("Figure~\\ref{a} and A~B");
  });
});

describe("straight-double-quotes", () => {
  test("offers an unsafe fix to `` and ''", () => {
    const text = 'He said "hello there".';

    expect(codes(text)).toEqual(["straight-double-quotes"]);
    expect(fixed(text)).toBe(text);
    expect(fixed(text, true)).toBe("He said ``hello there''.");
  });

  test("leaves babel shorthands alone", () => {
    expect(codes('Stra"se and "a')).toEqual([]);
  });
});

describe("opening-quote", () => {
  test("offers an unsafe fix to open with backticks", () => {
    expect(fixed("a 'single' and ''double''", true)).toBe(
      "a `single' and ``double''",
    );
  });

  test("leaves apostrophes alone", () => {
    expect(codes("don't, the '90s, rock 'n roll")).toEqual([]);
  });
});

describe("number-range-dash", () => {
  test("is off by default and finds hyphenated number ranges when on", () => {
    const rules = { "number-range-dash": "warning" } as const;

    expect(codes("pages 10-20")).toEqual([]);
    expect(codes("pages 10-20 on 2026-12-02 or x-1", { rules })).toEqual([
      "number-range-dash",
    ]);
    expect(fix("pages 10-20", { rules, unsafe: true }).output).toBe(
      "pages 10--20",
    );
  });
});

describe("math-operator", () => {
  test("adds a backslash to operators typed as letters", () => {
    expect(fixed("$sin x + log(y) + \\frac{max}{2}$")).toBe(
      "$\\sin x + \\log(y) + \\frac{\\max}{2}$",
    );
    expect(fixed("\\begin{align} lim_{n} \\end{align}")).toBe(
      "\\begin{align} \\lim_{n} \\end{align}",
    );
  });

  test("leaves words, scripts and text inside math alone", () => {
    expect(
      codes(
        "$asin + x_{max} + x_max + \\mathrm{sin} + \\text{min} + \\operatorname{sin}$ sin",
      ),
    ).toEqual([]);
  });
});

describe("script-braces", () => {
  test("braces several digits", () => {
    expect(fixed("$10^10 + x_12$")).toBe("$10^{10} + x_{12}$");
  });

  test("leaves letters, single digits, braces and labels alone", () => {
    expect(
      codes(
        "$x^2 + x_{ij} + x_ij + W_qV + e^x$ \\begin{equation} a \\label{eq_ab} \\end{equation}",
      ),
    ).toEqual([]);
  });
});

describe("display-math-dollars", () => {
  test("replaces $$ with \\[ and \\]", () => {
    expect(fixed("$$ a = b $$")).toBe("\\[ a = b \\]");
    expect(codes("\\[ a \\] $a$")).toEqual([]);
  });
});

describe("font rules", () => {
  test("font-declaration-argument suggests the command form", () => {
    expect(found("\\em{word} \\bfseries{x}")).toEqual([
      "font-declaration-argument@1:1",
      "font-declaration-argument@1:11",
    ]);
    expect(fixed("\\em{word}", true)).toBe("\\emph{word}");
    expect(fixed("\\em{word}")).toBe("\\em{word}");
  });

  test("deprecated-font-command turns {\\bf x} into \\textbf{x} safely", () => {
    expect(fixed("A {\\bf bold} and {\\it x} word")).toBe(
      "A \\textbf{bold} and \\textit{x} word",
    );
    expect(fixed("\\caption{\\bf Results.} and {\\tt {\\small code}}")).toBe(
      "\\caption{\\textbf{Results.}} and \\texttt{{\\small code}}",
    );
    expect(fixed("$\\log({\\rm softmax}) + i^{\\rm th}$")).toBe(
      "$\\log(\\mathrm{softmax}) + i^{\\mathrm{th}}$",
    );
  });

  test("deprecated-font-command fixes are unsafe where the font could change", () => {
    // Another switch in the group, or a font change around it.
    expect(fixed("{\\bf\\it x} {\\it a {\\bf b}} \\emph{{\\bf c}}")).toBe(
      "{\\bf\\it x} \\textit{a {\\bf b}} \\emph{{\\bf c}}",
    );
    expect(fixed("{\\bf\\it x} {\\it a {\\bf b}}", true)).toBe(
      "\\textbf{\\itshape x} \\textit{a \\textbf{b}}",
    );
    // A switch that doesn't open its group, or a group with a paragraph break.
    expect(fixed("{a \\bf b} {\\bf a\n\nb}", true)).toBe(
      "{a \\bfseries b} {\\bfseries a\n\nb}",
    );

    const [math] = lint("$x \\sc y$");

    expect(math?.fixes).toBeUndefined();
    expect(codes("\\bfseries x \\textbf{y} {\\em z} $\\mathbf{a}$")).toEqual(
      [],
    );
  });
});

describe("eqnarray and obsolete-package", () => {
  test("report without fixes", () => {
    const diagnostics = lint(
      "\\usepackage[final]{epsfig, amsmath,subfigure}\n\\begin{eqnarray*} a \\end{eqnarray*}",
    );

    expect(
      diagnostics.map(({ code, column, message, fixes }) => [
        code,
        column,
        message,
        fixes,
      ]),
    ).toEqual([
      [
        "obsolete-package",
        20,
        "The epsfig package is obsolete; use graphicx",
        undefined,
      ],
      [
        "obsolete-package",
        36,
        "The subfigure package is obsolete; use subcaption",
        undefined,
      ],
      [
        "eqnarray",
        8,
        "eqnarray* spaces equations badly; use align* from amsmath",
        undefined,
      ],
    ]);
  });
});

describe("suppressions", () => {
  test("cover their own line, the next line, a range or the file", () => {
    expect(
      codes(
        [
          "Wait... % texfolia-ignore ellipsis",
          "% texfolia-ignore ellipsis: a quotation",
          "Wait...",
          "Wait...",
          "% texfolia-ignore-start ellipsis",
          "Wait...",
          "% texfolia-ignore-end",
          "Wait...",
        ].join("\n"),
      ),
    ).toEqual(["ellipsis", "ellipsis"]);
    expect(codes("% texfolia-ignore-file\nWait... e.g. this")).toEqual([]);
  });

  test("unused-suppression reports and removes codes that cover nothing", () => {
    const text = [
      "Wait... % texfolia-ignore ellipsis, math-operator, nope",
      "% texfolia-ignore ellipsis",
      "Fine.",
      "% texfolia-ignore-start ellipsis",
      "Fine.",
      "% texfolia-ignore-end",
    ].join("\n");

    expect(
      lint(text).map(({ line, message }) => `${line}: ${message}`),
    ).toEqual([
      "1: No rule is named “nope” and “math-operator” covers no problems",
      "2: This suppression of “ellipsis” covers no problems",
      "4: This suppression of “ellipsis” covers no problems",
    ]);
    expect(fixed(text)).toBe(
      "Wait... % texfolia-ignore ellipsis\nFine.\nFine.",
    );
  });

  test("codes of rules that are off aren't reported as unused", () => {
    expect(
      codes("% texfolia-ignore number-range-dash\nFine.", {
        rules: { "unused-suppression": "warning" },
      }),
    ).toEqual([]);
  });
});

describe("fix", () => {
  test("applies safe fixes in rounds and returns what is left", () => {
    const result = fix('\\LaTeX is... "fun" e.g. this \\ref{a}');

    expect(result.output).toBe(
      '\\LaTeX{} is\\dots{} "fun" e.g.\\ this~\\ref{a}',
    );
    expect(result.fixed).toBe(4);
    expect(result.diagnostics.map(({ code }) => code)).toEqual([
      "straight-double-quotes",
    ]);
  });
});

describe("definitions", () => {
  test("\\def bodies aren't linted like prose", () => {
    expect(codes("\\def\\x#1{\\tt Wait... #1} Wait...")).toEqual(["ellipsis"]);
  });
});

test("parseConfig warns about unknown rule codes, and keeps the config", () => {
  const text = '[lint.rules]\nellipsis = "off"\n"elipsis" = "off"\n';
  const { config, diagnostics } = parseConfig(text);

  expect(config).toEqual({
    lint: { rules: { ellipsis: "off", elipsis: "off" } },
  });
  expect(diagnostics).toEqual([
    {
      source: "config",
      code: "unknown-rule",
      severity: "warning",
      message: "lint.rules: No rule is named “elipsis”",
      path: "texfolia.toml",
      line: 3,
      column: 1,
      endLine: 3,
      endColumn: 10,
    },
  ]);
  expect(
    parseConfig("[lint]\nrules = { nope = 'off' }", "a/texfolia.toml")
      .diagnostics[0],
  ).toMatchObject({
    path: "a/texfolia.toml",
    line: 2,
    column: 11,
    endColumn: 15,
  });
});

// The Rust parser's results for the shared fixtures, beside each .toml.
const fixtureDir = new URL("../../latex/test/config/", import.meta.url);
const configFixtures = ["valid", "invalid", "rust-only"].flatMap((group) =>
  readdirSync(new URL(`${group}/`, fixtureDir))
    .filter((name) => name.endsWith(".toml"))
    .map((name) => `${group}/${name}`),
);

test.each(configFixtures)(
  "parseConfig in Node and in WebAssembly matches Rust on %s",
  async (name) => {
    const text = readFileSync(new URL(name, fixtureDir), "utf8");
    const expected = JSON.parse(
      readFileSync(
        new URL(name.replace(/\.toml$/, ".json"), fixtureDir),
        "utf8",
      ),
    );
    await browser.initLint({
      wasmModule: readFileSync(
        new URL("wasm/texfolia_wasm_bg.wasm", import.meta.url),
      ),
    });

    expect(parseConfig(text)).toEqual(expected);
    expect(browser.parseConfig(text)).toEqual(expected);
  },
);

test("texfolia.schema.json lists every rule (run `bun run generate:rules-schema`)", () => {
  expect(schema.properties.lint.properties.rules.properties as unknown).toEqual(
    ruleSchemaProperties(),
  );
});

test("a switch opening a styled command's argument gets an unsafe fix", () => {
  const [diagnostic] = lint("\\textbf{\\it x}");

  expect(diagnostic?.fixes?.[0]?.safe).toBe(false);
});

describe("incremental session", () => {
  test("tracks edits by UTF-16 offsets and returns offset diagnostics with fixes", () => {
    const doc = createLintDocument("Hello world.\n\nSecond paragraph.");
    try {
      expect(doc.diagnostics()).toEqual([]);

      doc.replace(5, 5, "...");
      const problems = doc.diagnostics({ path: "main.tex" });

      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatchObject({
        code: "ellipsis",
        path: "main.tex",
        from: 5,
        to: 8,
        line: 1,
        column: 6,
        endLine: 1,
        endColumn: 9,
      });
      expect(problems[0]?.fixes?.[0]).toEqual({
        title: "Use \\dots",
        safe: true,
        edits: [{ from: 5, to: 8, text: "\\dots{}" }],
      });
      expect(doc.scannedUnits()).toBeGreaterThan(0);

      doc.replace(5, 8, "");

      expect(doc.diagnostics()).toEqual([]);
    } finally {
      doc.dispose();
    }
  });

  test("fixEdits selects safe edits without overlap", () => {
    const doc = createLintDocument(
      'Wait... see figure \\ref{a}, {\\bf b} and "c".',
    );
    try {
      expect(doc.fixEdits()).toEqual([
        { from: 4, to: 7, text: "\\dots{}" },
        { from: 18, to: 19, text: "~" },
        { from: 28, to: 33, text: "\\textbf{" },
      ]);
    } finally {
      doc.dispose();
    }
  });

  test("createAnalysisDocument extracts symbols and outline incrementally", () => {
    const doc = createAnalysisDocument(
      "\\usepackage{amsmath}\n\\section{Intro}\n\\label{sec:intro}\n\\cite{knuth}\n",
    );
    try {
      expect(doc.symbols()).toMatchObject({
        packages: ["amsmath"],
        labels: ["sec:intro"],
        citations: [{ key: "knuth" }],
        outline: [{ kind: "section", line: 2, level: 2, title: "Intro" }],
      });

      doc.setText(
        "\\usepackage{amsmath}\n\\section{Intro}\n\\label{sec:intro}\n\\subsection{Next}\n\\ref{sec:intro}\n",
      );

      expect(doc.symbols()).toMatchObject({
        packages: ["amsmath"],
        labels: ["sec:intro"],
        citations: [],
        references: [{ key: "sec:intro" }],
        outline: [
          { kind: "section", line: 2, level: 2, title: "Intro" },
          { kind: "section", line: 4, level: 3, title: "Next" },
        ],
      });
    } finally {
      doc.dispose();
    }
  });

  test("lintSpliced attributes cross-file diagnostics back to originating files", () => {
    const prefix = "\\begin{document}\r\n";
    const include = "\\input{chapter}";
    const suffix = "😀 Wait... here.\r\n\\end{document}\r\n";
    const main = `${prefix}${include}${suffix}`;
    const chapter = "Intro.\r\n😀 Wait... here.\r\n";
    const combined = `${prefix}${chapter}\n${suffix}`;
    const prefixLen = prefix.length;
    const chapterEnd = prefixLen + new TextEncoder().encode(chapter).length;
    const diagnostics = lintSpliced(
      combined,
      [
        { fileIndex: 0, combinedFrom: 0, combinedTo: prefixLen, fileOffset: 0 },
        {
          fileIndex: 1,
          combinedFrom: prefixLen,
          combinedTo: chapterEnd,
          fileOffset: 0,
        },
        {
          fileIndex: 0,
          combinedFrom: chapterEnd + 1,
          combinedTo: new TextEncoder().encode(combined).length,
          fileOffset: prefixLen + include.length,
        },
      ],
      [
        { text: main, path: "main.tex", rules: { ellipsis: "info" } },
        { text: chapter, path: "chapter.tex" },
      ],
    );

    expect(diagnostics).toEqual([
      ...lint(chapter, { path: "chapter.tex" }),
      ...lint(main, { path: "main.tex", rules: { ellipsis: "info" } }),
    ]);
    expect(diagnostics).toHaveLength(2);
  });

  test("lintSpliced drops a suppression fix with edits in two files", () => {
    const first = "% texfolia-ignore-start ellipsis\r\nFine\r\n";
    const second = "% texfolia-ignore-end\r\n";
    const combined = first + second;
    const diagnostics = lintSpliced(
      combined,
      [
        {
          fileIndex: 0,
          combinedFrom: 0,
          combinedTo: first.length,
          fileOffset: 0,
        },
        {
          fileIndex: 1,
          combinedFrom: first.length,
          combinedTo: combined.length,
          fileOffset: 0,
        },
      ],
      [
        { text: first, path: "first.tex" },
        { text: second, path: "second.tex" },
      ],
    );

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "unused-suppression",
      path: "first.tex",
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 33,
    });
    expect(diagnostics[0]?.fixes).toBeUndefined();
  });
});
