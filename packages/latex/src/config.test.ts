import { expect, test } from "bun:test";

import { texFmtConfigKeys } from "@texfolia/fmt";

import { parseConfig } from "./config.js";
import { jsonSchemas } from "./json-schema.js";

test("parseConfig reads fmt and lint tables", () => {
  expect(
    parseConfig(`[fmt]
wraplen = 100
tabchar = "tab"
format-tables = true
lists = ["steps"]

[lint.rules]
unmatched-brace = "off"
`),
  ).toEqual({
    config: {
      fmt: {
        wraplen: 100,
        tabchar: "tab",
        "format-tables": true,
        lists: ["steps"],
      },
      lint: { rules: { "unmatched-brace": "off" } },
    },
    diagnostics: [],
  });
  expect(parseConfig("")).toEqual({ config: {}, diagnostics: [] });
});

test("parseConfig reads compile and spelling tables", () => {
  expect(
    parseConfig(`[compile]
main = "chapters/thesis.tex"
engine = "lualatex"

[spelling]
language = "en-GB"
grammar = false
`).config,
  ).toEqual({
    compile: { main: "chapters/thesis.tex", engine: "lualatex" },
    spelling: { language: "en-GB", grammar: false },
  });
  for (const main of [
    "/main.tex",
    "../main.tex",
    "a/./main.tex",
    "a//main.tex",
    "a\\main.tex",
    "main.txt",
  ])
    expect(
      parseConfig(`[compile]\nmain = ${JSON.stringify(main)}\n`).diagnostics,
    ).toMatchObject([
      {
        code: "invalid-value",
        line: 2,
        message: "compile.main: Use a .tex file, relative to texfolia.toml",
      },
    ]);
  expect(
    parseConfig('[spelling]\nlanguage = "fr"\n').diagnostics[0]?.message,
  ).toBe(
    'spelling.language: Invalid type: Expected ("en-US" | "en-GB" | "en-CA" | "off") but received "fr"',
  );
});

test("parseConfig reports TOML syntax errors where they are", () => {
  const { config, diagnostics } = parseConfig(
    "[fmt]\nwrap = \n",
    "a/texfolia.toml",
  );
  expect(config).toBeUndefined();
  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]).toMatchObject({
    source: "config",
    code: "invalid-toml",
    severity: "error",
    path: "a/texfolia.toml",
    line: 2,
  });
  expect(diagnostics[0]!.message).not.toContain("\n");
});

test("parseConfig points schema errors at the key", () => {
  const { config, diagnostics } = parseConfig(`[lint]
rules = {}

[fmt]
wrap = true
tabsize = 300
colour = "red"

[unknown]
`);
  expect(config).toBeUndefined();
  expect(
    diagnostics.map(({ code, message, line, column, endColumn }) => ({
      code,
      message,
      line,
      column,
      endColumn,
    })),
  ).toEqual([
    {
      code: "invalid-value",
      message: expect.stringMatching(/^fmt.tabsize: /),
      line: 6,
      column: 1,
      endColumn: 8,
    },
    {
      code: "unknown-key",
      message: "fmt.colour: Unknown key",
      line: 7,
      column: 1,
      endColumn: 7,
    },
    {
      code: "unknown-key",
      message: "unknown: Unknown key",
      line: 9,
      column: 1,
      endColumn: 10,
    },
  ]);
});

test("parseConfig checks rule codes and levels", () => {
  const { diagnostics } = parseConfig(`[lint.rules]
Bad_Code = "error"
unmatched-math = "loud"
`);
  expect(diagnostics.map(({ code, line }) => [code, line])).toEqual([
    ["invalid-value", 2],
    ["invalid-value", 3],
  ]);
});

test("[fmt] has every tex-fmt formatting key, under tex-fmt's names", () => {
  const upstream = Object.values(texFmtConfigKeys)
    .filter((key) => key !== "verbosity")
    .sort();
  expect(
    Object.keys(
      (
        jsonSchemas.texfolia.properties as Record<
          string,
          { properties: object }
        >
      ).fmt!.properties,
    ).sort(),
  ).toEqual(upstream);
});

test("the JSON Schema files are current (run `bun run schemas`)", async () => {
  for (const [name, schema] of Object.entries(jsonSchemas))
    expect(
      await Bun.file(
        new URL(`../schemas/${name}.schema.json`, import.meta.url),
      ).json(),
    ).toEqual(JSON.parse(JSON.stringify(schema)));
});
