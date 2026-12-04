import { expect, test } from "bun:test";

import * as v from "valibot";

import { nodeNameSchema } from "./project.schema";

test("source names reject colons and paths beyond the compiler's byte limit", () => {
  for (const name of ["chapter:1.tex", "a".repeat(241), "é".repeat(121)])
    expect(v.safeParse(nodeNameSchema, name).success).toBe(false);
  for (const name of ["chapter.tex", "a".repeat(240), "é".repeat(120)])
    expect(v.parse(nodeNameSchema, name)).toBe(name);
});
