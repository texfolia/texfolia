import { expect, test } from "bun:test";

import { compileEngines } from "@texfolia/contracts";
import {
  applyConfigEdit,
  compileEngines as configEngines,
  editConfig,
  parseConfig,
  spellingLanguages as configLanguages,
} from "@texfolia/latex";

import { spellingLanguages } from "#/lib/editor/spelling/languages";

import {
  defaultLegacyProjectSettings,
  hasLegacySettings,
  legacyConfigEntries,
  projectSettings,
} from "./project-config";

test("texfolia.toml offers the engines and languages the app knows", () => {
  expect([...configEngines]).toEqual([...compileEngines]);
  expect([...configLanguages]).toEqual([...spellingLanguages]);
});

test("texfolia.toml settings win over the project's row", () => {
  const legacy = {
    ...defaultLegacyProjectSettings,
    formatIndent: 4,
    engine: "xelatex" as const,
    mainFile: "old.tex",
    spellcheckLanguage: "fr",
  };
  expect(projectSettings(undefined, legacy)).toEqual({
    mainFile: "old.tex",
    engine: "xelatex",
    spelling: { language: "off", grammar: true },
    formatting: { indent: 4, wrap: true, width: 80, fmt: undefined },
  });
  const { config } = parseConfig(
    '[compile]\nmain = "thesis.tex"\nengine = "lualatex"\n[spelling]\nlanguage = "en-GB"\ngrammar = false\n[fmt]\ntabsize = 3\n',
  );
  expect(projectSettings(config, legacy)).toEqual({
    mainFile: "thesis.tex",
    engine: "lualatex",
    spelling: { language: "en-GB", grammar: false },
    formatting: { indent: 4, wrap: true, width: 80, fmt: { tabsize: 3 } },
  });
});

test("the row's settings move into texfolia.toml, except keys it sets", () => {
  expect(hasLegacySettings(defaultLegacyProjectSettings)).toBe(false);
  const legacy = {
    formatIndent: 4,
    formatWrap: false,
    formatWidth: 100,
    spellcheckLanguage: "de",
    grammarCheck: false,
    mainFile: "chapters/thesis.tex",
    engine: "lualatex" as const,
  };
  expect(hasLegacySettings(legacy)).toBe(true);
  const text = "# Ours\n[fmt]\nwraplen = 72\n";
  let next = text;
  for (const [path, value] of legacyConfigEntries(
    legacy,
    parseConfig(text).config!,
  ))
    next = applyConfigEdit(next, editConfig(next, path, value));
  expect(next).toBe(`# Ours
[fmt]
wraplen = 72
tabsize = 4
wrap = false

[compile]
main = "chapters/thesis.tex"
engine = "lualatex"

[spelling]
language = "off"
grammar = false
`);
  expect(parseConfig(next).diagnostics).toEqual([]);
  // A path the file couldn't hold stays on the row's side.
  expect(
    legacyConfigEntries(
      { ...defaultLegacyProjectSettings, mainFile: "../x.tex" },
      {},
    ),
  ).toEqual([]);
});
