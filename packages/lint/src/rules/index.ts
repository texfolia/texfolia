import type { Rule } from "../rule.js";
import {
  deprecatedFontCommand,
  eqnarray,
  fontDeclarationArgument,
  obsoletePackage,
} from "./legacy.js";
import { displayMathDollars, mathOperator, scriptBraces } from "./math.js";
import {
  abbreviationSpacing,
  commandSpace,
  ellipsis,
  footnoteSpace,
  nonbreakingSpace,
  numberRangeDash,
  openingQuote,
  spaceAroundTie,
  spaceBeforePunctuation,
  straightDoubleQuotes,
} from "./typography.js";

// `checkSyntax` from @texfolia/latex/syntax runs these three.
const syntaxRules: Rule[] = [
  {
    code: "unmatched-environment",
    category: "correctness",
    level: "error",
    fix: "none",
    description:
      "Finds \\begin without a matching \\end, and \\end without a \\begin (ChkTeX 9, 10, 15).",
  },
  {
    code: "unmatched-brace",
    category: "correctness",
    level: "error",
    fix: "none",
    description:
      "Finds { without a matching }, and } without a { (ChkTeX 9, 10, 17).",
  },
  {
    code: "unmatched-math",
    category: "correctness",
    level: "error",
    fix: "none",
    description:
      "Finds math opened with $, $$, \\( or \\[ and not closed, or closed with the wrong delimiter (ChkTeX 16).",
  },
];

/** Reports suppression comments that suppress nothing. The linter runs it. */
export const unusedSuppression: Rule = {
  code: "unused-suppression",
  category: "suspicious",
  level: "warning",
  fix: "safe",
  description:
    "Finds % texfolia-ignore comments that suppress nothing, or name rules that don't exist.",
};

/** Every lint rule, in the order they're documented. */
export const rules: readonly Rule[] = [
  ...syntaxRules,
  commandSpace,
  fontDeclarationArgument,
  scriptBraces,
  unusedSuppression,
  nonbreakingSpace,
  footnoteSpace,
  ellipsis,
  abbreviationSpacing,
  spaceBeforePunctuation,
  spaceAroundTie,
  straightDoubleQuotes,
  openingQuote,
  mathOperator,
  displayMathDollars,
  deprecatedFontCommand,
  eqnarray,
  obsoletePackage,
  numberRangeDash,
];

/** Rules by code. */
export const rulesByCode: ReadonlyMap<string, Rule> = new Map(
  rules.map((rule) => [rule.code, rule]),
);
