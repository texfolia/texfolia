import { expect, test } from "bun:test";

import {
  addPersonalWord,
  defaultSettings,
  parseSettings,
  personalDictionaryHas,
} from "./settings.schema";

test("parseSettings returns defaults for invalid input and keeps valid settings", () => {
  expect(parseSettings(null)).toEqual(defaultSettings);
  expect(parseSettings({})).toEqual(defaultSettings);

  const custom = {
    ...defaultSettings,
    editor: { ...defaultSettings.editor, fontSize: 16, keymap: "vim" as const },
  };

  expect(parseSettings(custom)).toEqual(custom);
});

test("personal dictionary normalizes, deduplicates, and matches case-insensitively", () => {
  const words = addPersonalWord(addPersonalWord([], "Texfolia"), "Texfolia");

  expect(words).toEqual(["Texfolia"]);
  expect(personalDictionaryHas(new Set(["latex"]), "LaTeX")).toBe(true);
});
