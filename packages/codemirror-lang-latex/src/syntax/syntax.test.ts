import { describe, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fileTests } from "@lezer/generator/test";

import { bibtexParser, parser } from "./index.js";

describe("LaTeX grammar corpus", () => {
  const cases = readFileSync(
    join(import.meta.dir, "../../test/cases.txt"),
    "utf8",
  );
  for (const { name, run } of fileTests(cases, "cases.txt"))
    test(name, () => run(parser));
});

describe("BibTeX grammar corpus", () => {
  const cases = readFileSync(
    join(import.meta.dir, "../../test/bibtex.txt"),
    "utf8",
  );
  for (const { name, run } of fileTests(cases, "bibtex.txt"))
    test(name, () => run(bibtexParser));
});
