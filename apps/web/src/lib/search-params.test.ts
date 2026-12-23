import { expect, test } from "bun:test";

import { parseSearch, stringifySearch } from "./search-params.ts";

test("search params keep their exact text", () => {
  const search =
    "?state=0123456789012345678901&scope=mcp%3Aread+mcp%3Awrite&resource=a&resource=b&prompt=null&sig=a%2Bb%3D";
  expect(parseSearch(search)).toMatchObject({
    state: "0123456789012345678901",
    scope: "mcp:read mcp:write",
    resource: ["a", "b"],
    prompt: "null",
    sig: "a+b=",
  });
  expect(stringifySearch(parseSearch(search))).toBe(search);
});

test("params that are not set stay out of the address", () => {
  expect(stringifySearch({ view: undefined })).toBe("");
});
