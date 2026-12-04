import { expect, test } from "bun:test";

import { parseList } from "#/lib/settings/config-list";

import { configValueProblem } from "./project-config";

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

test("list rows read names, or quoted single characters", () => {
  expect(parseList(" proof , theorem,,")).toEqual(["proof", "theorem"]);
  expect(parseList('" " ","', true)).toEqual([" ", ","]);
  expect(parseList('"\\"" "a"', true)).toEqual(['"', "a"]);
  expect(parseList('" " , x', true)).toMatch(/double quotes/);
  expect(parseList('"\\q"', true)).toMatch(/double quotes/);
});
