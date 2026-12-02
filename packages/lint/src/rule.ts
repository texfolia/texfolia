import type { RuleLevel } from "@texfolia/latex";

import type { LintDocument } from "./document.js";

/**
 * What kind of problem a rule finds, as in oxlint and Biome. Correctness
 * problems break the document; suspicious ones are probably mistakes; style
 * and deprecated ones are typographic conventions and outdated LaTeX; pedantic
 * rules are often right but noisy, so they start off.
 */
export type RuleCategory =
  "correctness" | "suspicious" | "style" | "deprecated" | "pedantic";

/**
 * Which fixes a rule offers: only safe ones, only unsafe ones, some of each,
 * or none.
 */
export type RuleFixKind = "safe" | "unsafe" | "mixed" | "none";

/** An edit to the linted text, by offset. */
export type OffsetEdit = { from: number; to: number; text: string };

export type LintFix = {
  title: string;
  edits: OffsetEdit[];
  /** Whether it only corrects the problem and keeps what the author meant. */
  safe: boolean;
};

/** A problem a rule found, by offset in the linted text. */
export type LintProblem = {
  from: number;
  to: number;
  /** One sentence, without a trailing period. */
  message: string;
  fix?: LintFix;
};

export type RuleMeta = {
  /** The rule's code: its name in `[lint.rules]` and in suppressions. */
  code: string;
  category: RuleCategory;
  /** Its level when `[lint.rules]` doesn't set one. */
  level: RuleLevel;
  fix: RuleFixKind;
  /** What it checks, in one sentence. */
  description: string;
};

export type Rule = RuleMeta & {
  /**
   * Reports the rule's problems in a document. The syntax rules have none:
   * `checkSyntax` from `@texfolia/latex/syntax` runs them.
   */
  check?: (
    document: LintDocument,
    report: (problem: LintProblem) => void,
  ) => void;
};
