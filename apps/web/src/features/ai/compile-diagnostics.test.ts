import { expect, test } from "bun:test";

import type { Diagnostic } from "#/features/compile/diagnostics-schema";

import {
  chooseDiagnostics,
  diagnosticsTokenBudget,
} from "./compile-diagnostics";

const diagnostic = (
  severity: Diagnostic["severity"],
  line: number,
  kind: Diagnostic["kind"] = severity === "error" ? "error" : "warning",
): Diagnostic => ({
  severity,
  kind,
  source: "tex",
  message: `${severity} ${line}`,
  path: "main.tex",
  line,
});

test("shows errors first, then warnings, then info, each in the log's order", () => {
  const { diagnostics, omitted } = chooseDiagnostics([
    diagnostic("warning", 1),
    diagnostic("info", 2, "bad-box"),
    diagnostic("error", 3),
    diagnostic("warning", 4),
    diagnostic("error", 5),
  ]);

  expect(diagnostics.map(({ line }) => line)).toEqual([3, 5, 1, 4, 2]);
  expect(omitted).toEqual({});
});

test("counts what it leaves out by kind, with what the compiler left out", () => {
  const many = Array.from({ length: 300 }, (_, index) =>
    diagnostic("warning", index + 1, "undefined-citation"),
  );
  const { diagnostics, omitted } = chooseDiagnostics(
    [diagnostic("error", 9), ...many, diagnostic("info", 7, "bad-box")],
    { "bad-box": 40 },
  );

  expect(diagnostics[0]?.severity).toBe("error");
  expect(diagnostics.length).toBeGreaterThan(20);
  expect(diagnostics.length).toBeLessThan(300);
  expect(omitted).toEqual({
    "undefined-citation": 300 - (diagnostics.length - 1),
    "bad-box": 41,
  });
});

test("never shows a warning in place of an error", () => {
  const huge = (line: number): Diagnostic => ({
    ...diagnostic("error", line),
    context: "x".repeat(8_000),
  });
  const { diagnostics, omitted } = chooseDiagnostics([
    diagnostic("warning", 1),
    huge(2),
    huge(3),
    diagnostic("error", 4),
  ]);

  // The first error always shows; the second doesn't fit, and nothing after it.
  expect(diagnostics.map(({ line }) => line)).toEqual([2]);
  expect(omitted).toEqual({ error: 2, warning: 1 });
});

// A 527-page thesis with 32 errors among thousands of warnings, with
// diagnostics as the compiler reports them (their sizes are those of real TeX
// Live logs: the compiler's tests have the logs).
function thesis() {
  const errors = Array.from({ length: 32 }, (_, index): Diagnostic => ({
    severity: "error",
    kind: "error",
    source: "tex",
    message: "Undefined control sequence.",
    path: `chapters/chapter${String(index + 1).padStart(2, "0")}.tex`,
    line: 100 + index,
    context: "This line uses \\undefinedmacro{} by mistake.",
    hint: "A command is misspelled, or the package that defines it isn't loaded. The undefined command is the last one on the error's source line.",
  }));
  const warnings = [
    ...Array.from({ length: 3_114 }, (_, index): Diagnostic => ({
      severity: "warning",
      kind: "undefined-citation",
      source: "tex",
      message: `LaTeX Warning: Citation 'missing${index}x${index * 7}' on page 12 undefined on input line ${index + 5}.`,
      path: `chapters/chapter${String((index % 32) + 1).padStart(2, "0")}.tex`,
      line: index + 5,
      hint: "The citation key isn't in the bibliography files, or the bibliography hasn't been processed yet.",
    })),
    ...Array.from({ length: 70 }, (_, index): Diagnostic => ({
      severity: "warning",
      kind: "bad-box",
      source: "tex",
      message: `Overfull \\hbox (${index}.05515pt too wide) in paragraph at lines ${index + 3}--${index + 4}`,
      path: "chapters/chapter01.tex",
      line: index + 3,
      endLine: index + 4,
      hint: "A line sticks out into the margin. Rephrase it, allow hyphenation, or shrink the content.",
    })),
  ];
  // The log's order: the warnings are spread among the errors.
  return { errors, all: [...warnings.slice(0, 1_000), ...errors, ...warnings] };
}

test("shows every error of a thesis within the budget, and counts the rest", () => {
  const { errors, all } = thesis();
  const { diagnostics, omitted } = chooseDiagnostics(all);

  expect(diagnostics.slice(0, 32)).toEqual(errors);

  const tokens = (value: unknown) =>
    Math.ceil(new TextEncoder().encode(JSON.stringify(value)).byteLength / 4);

  // The errors alone take about half the budget, and about 55 diagnostics fit.
  expect(tokens(errors)).toBeLessThan(diagnosticsTokenBudget * 0.7);
  expect(tokens(diagnostics)).toBeLessThanOrEqual(diagnosticsTokenBudget);
  expect(diagnostics.length).toBeGreaterThan(40);
  expect(diagnostics.length).toBeLessThan(80);
  expect(Object.values(omitted).reduce((sum, count) => sum + count, 0)).toBe(
    all.length - diagnostics.length,
  );
  expect(omitted["undefined-citation"]).toBeGreaterThan(3_000);
});
