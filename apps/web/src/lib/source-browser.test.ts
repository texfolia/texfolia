import { expect, test } from "bun:test";

import { sourceUrl } from "./source-browser";

test("source URLs cache only a known immutable object version", () => {
  expect(sourceUrl("p", "a")).toBe("/api/sources/p/a");
  expect(sourceUrl("p", "a", null)).toBe("/api/sources/p/a");
  expect(sourceUrl("p", "a", "file/a+b")).toBe(
    "/api/sources/p/a?v=file%2Fa%2Bb",
  );
});
