import { expect, test } from "bun:test";

import {
  applyConfigEdit,
  ConfigEditError,
  type ConfigValue,
  editConfig,
} from "./config-edit.js";
import { parseConfig } from "./config.js";

const edit = (text: string, path: string[], value: ConfigValue | undefined) =>
  applyConfigEdit(text, editConfig(text, path, value));

const commented = `# Shared by everyone in this project.
[fmt]
wraplen = 100 # wide screens
lists = [
  "steps", # numbered
  "tasks",
]

# Rules we disagree with.
[lint.rules]
ellipsis = "off"
`;

test("editConfig replaces a value and keeps comments", () => {
  expect(edit(commented, ["fmt", "wraplen"], 72)).toBe(
    commented.replace("wraplen = 100", "wraplen = 72"),
  );
  expect(edit(commented, ["fmt", "lists"], ["steps"])).toBe(
    commented.replace(/lists = \[[^\]]*\]/, 'lists = ["steps"]'),
  );
  expect(editConfig(commented, ["fmt", "wraplen"], 100)).toBeUndefined();
});

test("editConfig adds a key to the end of its table", () => {
  expect(edit(commented, ["fmt", "tabsize"], 4)).toBe(
    commented.replace('  "tasks",\n]', '  "tasks",\n]\ntabsize = 4'),
  );
  expect(edit(commented, ["lint", "rules", "nonbreaking-space"], "hint")).toBe(
    `${commented}nonbreaking-space = "hint"\n`,
  );
});

test("editConfig adds a table at the end of the file", () => {
  expect(edit(commented, ["compile", "engine"], "lualatex")).toBe(
    `${commented}\n[compile]\nengine = "lualatex"\n`,
  );
  expect(edit("", ["spelling", "language"], "en-GB")).toBe(
    '[spelling]\nlanguage = "en-GB"\n',
  );
  expect(edit("# empty\n\n\n", ["spelling", "grammar"], false)).toBe(
    "# empty\n\n[spelling]\ngrammar = false\n",
  );
});

test("editConfig removes a key, and its table once it's empty", () => {
  expect(edit(commented, ["fmt", "wraplen"], undefined)).toBe(
    commented.replace("wraplen = 100 # wide screens\n", ""),
  );
  expect(edit(commented, ["lint", "rules", "ellipsis"], undefined)).toBe(
    commented.replace('\n[lint.rules]\nellipsis = "off"\n', "\n"),
  );
  const two = '[compile]\nengine = "xelatex"\n\n[fmt]\nwrap = false\n';
  expect(edit(two, ["compile", "engine"], undefined)).toBe(
    "[fmt]\nwrap = false\n",
  );
  expect(edit(two, ["fmt", "wrap"], undefined)).toBe(
    '[compile]\nengine = "xelatex"\n',
  );
  expect(editConfig(two, ["fmt", "tabsize"], undefined)).toBeUndefined();
});

test("editConfig writes keys and strings TOML can read back", () => {
  const text = edit("", ["lint", "rules", "odd.code"], "off");
  expect(text).toBe('[lint.rules]\n"odd.code" = "off"\n');
  const quoted = edit("", ["compile", "main"], 'a "b"\\c.tex');
  expect(parseConfig(quoted).diagnostics[0]?.message).toContain("compile.main");
  expect(edit("", ["fmt", "wrap-chars"], [" ", '"'])).toBe(
    '[fmt]\nwrap-chars = [" ", "\\""]\n',
  );
});

test("editConfig keeps CRLF line endings", () => {
  expect(edit("[fmt]\r\nwrap = true\r\n", ["fmt", "wraplen"], 90)).toBe(
    "[fmt]\r\nwrap = true\r\nwraplen = 90\r\n",
  );
});

test("editConfig refuses files it would have to rewrite", () => {
  expect(() => editConfig("[fmt\n", ["fmt", "wrap"], true)).toThrow(
    ConfigEditError,
  );
  const blocked: [string, string[]][] = [
    ['lint = { rules = { ellipsis = "off" } }\n', ["lint", "rules", "x"]],
    ['[lint]\nrules = { ellipsis = "off" }\n', ["lint", "rules", "x"]],
    ["fmt.wrap = true\n", ["fmt", "wraplen"]],
  ];
  for (const [text, path] of blocked)
    expect(() => editConfig(text, path, "off")).toThrow(ConfigEditError);
  // A dotted key under the table's own header is fine.
  expect(
    edit(
      '[lint]\nrules.ellipsis = "off"\n',
      ["lint", "rules", "ellipsis"],
      "hint",
    ),
  ).toBe('[lint]\nrules.ellipsis = "hint"\n');
});

test("editConfig skips values that look like tables", () => {
  const text = 'verbatims = 1\n[fmt]\nverbatims = [\n  "[x]",\n]\n';
  expect(() => editConfig(text, ["fmt", "wrap"], true)).not.toThrow();
  expect(edit('[fmt]\nlists = [\n  ["a"],\n]\n', ["fmt", "wrap"], true)).toBe(
    '[fmt]\nlists = [\n  ["a"],\n]\nwrap = true\n',
  );
  expect(
    edit(
      '[fmt]\nnote = """\n[compile]\n"""\n',
      ["compile", "engine"],
      "xelatex",
    ),
  ).toBe(
    '[fmt]\nnote = """\n[compile]\n"""\n\n[compile]\nengine = "xelatex"\n',
  );
});
