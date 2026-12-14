import { expect, test } from "bun:test";

import {
  compileEngines as configEngines,
  spellingLanguages as configLanguages,
} from "@texfolia/latex";
import { parseConfig } from "@texfolia/lint";

import { compileEngines } from "#/features/compile/engines";
import { spellingLanguages } from "#/features/editor/spelling/languages";

import { configValueProblem, projectSettings } from "./project-config";

test("texfolia.toml offers the engines and languages the app knows", () => {
  expect([...configEngines]).toEqual([...compileEngines]);
  expect([...configLanguages]).toEqual([...spellingLanguages]);
});

test("texfolia.toml settings win over the defaults", () => {
  expect(projectSettings(undefined)).toEqual({
    mainFile: null,
    engine: "pdflatex",
    spelling: { language: "en-US", grammar: true },
    formatting: { indent: 2, wrap: true, width: 80, fmt: undefined },
  });

  const { config } = parseConfig(
    '[compile]\nmain = "thesis.tex"\nengine = "lualatex"\n[spelling]\nlanguage = "en-GB"\ngrammar = false\n[fmt]\ntabsize = 3\n',
  );

  expect(projectSettings(config)).toEqual({
    mainFile: "thesis.tex",
    engine: "lualatex",
    spelling: { language: "en-GB", grammar: false },
    formatting: { indent: 2, wrap: true, width: 80, fmt: { tabsize: 3 } },
  });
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
