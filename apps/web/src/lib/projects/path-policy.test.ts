import { expect, test } from "bun:test";

import * as v from "valibot";

import fixtures from "../../../../../fixtures/compiler/path-policy.json";
import {
  artifactPathSchema,
  maxProjectFiles,
  maxSourcePathBytes,
  nodeNameSchema,
  pathBytes,
  projectFileLimitMessage,
  sourcePathSchema,
} from "./path-policy";

// The Go engine reads the same fixtures in apps/compiler/path_policy_test.go.
for (const fixture of fixtures.paths)
  test(`path policy: ${JSON.stringify(fixture.path)}`, () => {
    expect(v.safeParse(artifactPathSchema, fixture.path).success).toBe(
      fixture.artifact,
    );
    expect(v.safeParse(sourcePathSchema, fixture.path).success).toBe(
      fixture.source,
    );
    expect(v.safeParse(nodeNameSchema, fixture.path).success).toBe(
      fixture.artifact &&
        pathBytes(fixture.path) <= maxSourcePathBytes &&
        !fixture.path.includes("/"),
    );

    if (fixture.source)
      expect(v.parse(sourcePathSchema, fixture.path)).toBe(fixture.path);
  });

test("matches the shared project file limit and message", () => {
  expect(maxProjectFiles).toBe(fixtures.maxProjectFiles);
  expect(projectFileLimitMessage).toBe(fixtures.fileLimitMessage);
});

test("reports the source length limit before other issues", () => {
  const issues = v.safeParse(sourcePathSchema, "a".repeat(300)).issues;

  expect(issues?.[0]?.message).toContain("240 UTF-8 bytes");
});
