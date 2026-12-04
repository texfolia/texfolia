import { expect, test } from "bun:test";

import { compileEngines } from "@texfolia/contracts";
import {
  compileEngines as configEngines,
  spellingLanguages as configLanguages,
} from "@texfolia/latex";
import { parseConfig } from "@texfolia/lint";

import { spellingLanguages } from "#/lib/editor/spelling/languages";

import {
  configValueProblem,
  defaultLegacyProjectSettings,
  hasLegacySettings,
  projectSettings,
  withLegacySettings,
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
  const next = withLegacySettings(text, legacy)!;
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
  // The parser decides what the file can hold: a main file outside the
  // project is left out, and the rest still moves.
  expect(
    withLegacySettings("", {
      ...defaultLegacyProjectSettings,
      mainFile: "../x.tex",
      engine: "xelatex",
    }),
  ).toBe('[compile]\nengine = "xelatex"\n');
  // A file that isn't valid waits until it's fixed.
  expect(withLegacySettings("[compile]\nengine = 1\n", legacy)).toBeUndefined();
});

const newConfigText = "# Project settings\n";

test("Settings asks the Rust parser whether a value fits, before writing it", () => {
  const text = "# Ours\n[fmt]\nwraplen = 90 # wide\n";
  expect(configValueProblem(text, ["fmt", "tabsize"], 4)).toBeUndefined();
  expect(configValueProblem(text, ["fmt", "tabsize"], 300)).toBe(
    "Expected a whole number from 0 to 255, found 300",
  );
  expect(configValueProblem(text, ["fmt", "wraplen"], -1)).toBe(
    "Expected a whole number from 0 to 4294967295, found -1",
  );
  expect(configValueProblem(text, ["fmt", "wraplen"], 2.5)).toBe(
    "texfolia.toml settings are whole numbers",
  );
  expect(
    configValueProblem(newConfigText, ["fmt", "wrap-chars"], [" ", "ab"]),
  ).toBe("Use single characters");
  expect(
    configValueProblem(newConfigText, ["fmt", "verbatims"], ["code", ""]),
  ).toBe("Environment names can't be empty");
  expect(
    configValueProblem(newConfigText, ["compile", "main"], "../thesis.tex"),
  ).toBe("Use a .tex file, relative to texfolia.toml");
});

test("a mistake elsewhere in the file isn't the edited key's", () => {
  const text = '[compile]\nengine = "tectonic"\n';
  expect(configValueProblem(text, ["fmt", "tabsize"], 4)).toBeUndefined();
  expect(configValueProblem(text, ["compile", "engine"], "xelatex")).toBe(
    undefined,
  );
});

test("a key Settings can't reach is reported, not rewritten", () => {
  expect(
    configValueProblem("fmt = { wrap = true }\n", ["fmt", "tabsize"], 4),
  ).toMatch(/Edit the file directly/);
  expect(configValueProblem("[fmt\n", ["fmt", "tabsize"], 4)).toMatch(
    /isn't valid TOML/,
  );
});
