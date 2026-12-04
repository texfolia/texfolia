import { ruleLevels } from "@texfolia/latex";

import { rules } from "./rules.js";

/** `[lint.rules]` in texfolia.schema.json: each rule's code, help and level. */
export function ruleSchemaProperties() {
  return Object.fromEntries(
    rules.map((rule) => [
      rule.code,
      {
        description: rule.description,
        type: "string",
        enum: [...ruleLevels],
        default: rule.level,
      },
    ]),
  );
}
