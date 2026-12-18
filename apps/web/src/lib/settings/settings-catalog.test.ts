import { expect, test } from "bun:test";

import {
  matchesSetting,
  resolveSpelling,
  searchSettings,
  settingEntries,
  settingSections,
} from "./settings-catalog";
import { defaultSettings } from "./settings.schema";

test("every setting belongs to a section of its scope, once", () => {
  const ids = new Set<string>();
  for (const entry of settingEntries) {
    expect(
      settingSections[entry.scope].some(({ id }) => id === entry.section),
    ).toBe(true);

    const key = `${entry.scope}:${entry.id}`;

    expect(ids.has(key)).toBe(false);

    ids.add(key);
  }
});

test("search matches every word, in titles, descriptions and keywords", () => {
  const theme = settingEntries.find(({ id }) => id === "appearance.dark")!;

  expect(matchesSetting(theme, "")).toBe(true);
  expect(matchesSetting(theme, "DARK scheme palette")).toBe(true);
  expect(matchesSetting(theme, "dark vim")).toBe(false);

  expect(searchSettings("user", "vim")).toEqual([
    {
      section: { id: "editor", title: "Editor" },
      entries: [settingEntries.find(({ id }) => id === "editor.keymap")!],
    },
  ]);
  expect(
    searchSettings("project", "xelatex").map(({ section }) => section.id),
  ).toEqual(["compile"]);
  expect(searchSettings("project", "nothing matches this")).toEqual([]);
});

test("a section matches by its own title", () => {
  const formatting = searchSettings("project", "formatting");

  expect(formatting.map(({ section }) => section.id)).toEqual(["formatting"]);
  expect(formatting[0]!.entries.length).toBe(5);
});

test("the project's spelling overrides the user's, key by key", () => {
  const user = { ...defaultSettings.spelling, language: "en-GB" as const };

  expect(resolveSpelling(undefined, user)).toEqual({
    language: "en-GB",
    grammar: true,
  });
  expect(resolveSpelling({ grammar: false }, user)).toEqual({
    language: "en-GB",
    grammar: false,
  });
  expect(resolveSpelling({ language: "off" }, user)).toEqual({
    language: "off",
    grammar: true,
  });
});
