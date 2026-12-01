import { expect, test } from "bun:test";

import { documentText, savedDocument } from "./account-documents";

test("only valid documents are copied to the database, without $schema", () => {
  expect(
    savedDocument(
      "settings",
      '{ "$schema": "./settings.schema.json", "editor.fontSize": 16 }',
    ),
  ).toEqual({ "editor.fontSize": 16 });
  expect(savedDocument("settings", "{ broken")).toBeUndefined();
  expect(
    savedDocument("settings", '{ "editor.fontSize": 99 }'),
  ).toBeUndefined();
  expect(savedDocument("keybindings", '{ "save": ["Mod+K", "S"] }')).toEqual({
    save: ["Mod+K", "S"],
  });
  expect(savedDocument("keybindings", '{ "nope": "A" }')).toBeUndefined();
});

test("documents are two-space JSON with $schema first", () => {
  expect(documentText({ b: 1, $schema: "x" })).toBe(
    '{\n  "$schema": "x",\n  "b": 1\n}\n',
  );
  expect(documentText({})).toBe("{}\n");
});
