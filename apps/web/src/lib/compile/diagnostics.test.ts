import { expect, test } from "bun:test";

import { diagnosticSchema } from "@texfolia/latex";
import * as v from "valibot";

import { toToolchainDiagnostic } from "./diagnostics";

test("compile diagnostics map to whole-line toolchain diagnostics", () => {
  const diagnostic = toToolchainDiagnostic({
    severity: "warning",
    kind: "bad-box",
    source: "tex",
    message: "Overfull \\hbox (1.2pt too wide) in paragraph",
    path: "chapters/intro.tex",
    line: 12,
    endLine: 14,
    hint: "A line sticks out into the margin.",
  });

  expect(diagnostic).toEqual({
    source: "compile",
    code: "bad-box",
    severity: "warning",
    message: "Overfull \\hbox (1.2pt too wide) in paragraph",
    path: "chapters/intro.tex",
    line: 12,
    endLine: 14,
  });
  expect(v.is(diagnosticSchema, diagnostic)).toBe(true);
});

test("compile diagnostics without a file and line have no place in the source", () => {
  expect(
    toToolchainDiagnostic({
      severity: "error",
      kind: "missing-font",
      source: "tex",
      message: "Font not found",
    }),
  ).toBeUndefined();
});
