import {
  applyFixes,
  type ApplyFixesOptions,
  type Diagnostic,
  type OffsetEdit,
  type RuleLevel,
} from "@texfolia/latex";

import { rules, rulesByCode } from "./rules.js";
import type {
  FixOptions,
  FixResult,
  LintOptions,
  OffsetDiagnostic,
} from "./types.js";

export { rules, rulesByCode };

/** Encode a JS string into a `Uint16Array` preserving exact UTF-16 code units. */
export function stringToUtf16(text: string): Uint16Array {
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; i++) units[i] = text.charCodeAt(i);
  return units;
}

/** A rule's level: the configured one, or its default. */
export function ruleLevel(
  code: string,
  configured?: LintOptions["rules"],
): RuleLevel {
  return configured?.[code] ?? rulesByCode.get(code)?.level ?? "off";
}

/** The codes in a `[lint.rules]` table that no rule has. */
export function unknownRules(configured: LintOptions["rules"]): string[] {
  return Object.keys(configured ?? {}).filter((code) => !rulesByCode.has(code));
}

/**
 * Computes non-overlapping offset edits for the first applicable fix of each
 * diagnostic, sorted by position. Avoids line/column conversion for editors
 * that already have `OffsetDiagnostic[]`.
 */
export function offsetFixEdits(
  diagnostics: readonly OffsetDiagnostic[],
  options: ApplyFixesOptions = {},
): { edits: OffsetEdit[]; applied: number } {
  const chosen: OffsetEdit[] = [];
  const overlap = (a: OffsetEdit, b: OffsetEdit) =>
    a.from === b.from || (a.from < b.to && b.from < a.to);
  let applied = 0;
  for (const diagnostic of diagnostics) {
    const fix = diagnostic.fixes?.find((fix) => fix.safe || options.unsafe);
    if (!fix || !fix.edits.length) continue;
    if (fix.edits.some((edit) => chosen.some((other) => overlap(edit, other))))
      continue;
    chosen.push(...fix.edits);
    applied++;
  }
  return { edits: chosen.sort((a, b) => a.from - b.from), applied };
}

/**
 * Lints and applies fixes until none apply, at most ten rounds: one fix can
 * reveal another, and overlapping fixes wait for the next round.
 */
export function runFix(
  lintFn: (text: string, options?: LintOptions) => Diagnostic[],
  text: string,
  options: FixOptions = {},
): FixResult {
  let output = text;
  let fixed = 0;
  let diagnostics = lintFn(output, options);
  for (let round = 0; round < 10; round++) {
    const result = applyFixes(output, diagnostics, { unsafe: options.unsafe });
    if (!result.applied || result.output === output) break;
    output = result.output;
    fixed += result.applied;
    diagnostics = lintFn(output, options);
  }
  return { output, fixed, diagnostics };
}

/** Serialize configured rule levels for WASM, omitting undefined entries. */
export function serializeRules(
  configured: LintOptions["rules"],
): string | undefined {
  if (!configured) return undefined;
  const entries = Object.entries(configured).filter(
    (entry): entry is [string, RuleLevel] => entry[1] !== undefined,
  );
  return entries.length
    ? JSON.stringify(Object.fromEntries(entries))
    : undefined;
}
