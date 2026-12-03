import { expect, test } from "bun:test";

import { compare, compareEdits, fuzzDocument } from "./differential.js";

// About 0.5 s and 2.5 s alone, but CI runs them beside many other tasks.
const timeout = 30_000;

// `bun run test/differential.ts` runs many more.
test(
  "matches the reference implementation on fuzzed documents",
  () => {
    for (let seed = 1; seed <= 1000; seed++)
      expect(compare(fuzzDocument(seed))).toEqual([]);
  },
  timeout,
);

test(
  "keeps documents identical to a fresh parse across edits",
  () => {
    for (let seed = 1; seed <= 1000; seed++)
      expect(compareEdits(seed)).toEqual([]);
  },
  timeout,
);
