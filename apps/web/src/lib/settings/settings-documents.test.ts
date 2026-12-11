import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  keybindingsDocumentSchema,
  settingsDocumentSchema,
  shortcutActionIds,
} from "#/lib/settings/settings-documents";
import { settingsJsonSchemas } from "#/lib/settings/settings-json-schema";

test("committed JSON Schemas match the Valibot schemas", async () => {
  for (const [name, schema] of Object.entries(settingsJsonSchemas)) {
    const committed = await Bun.file(
      new URL(`./schemas/${name}.schema.json`, import.meta.url),
    ).json();

    expect(
      committed,
      `Run bun run --cwd apps/web settings:schemas (${name})`,
    ).toEqual(JSON.parse(JSON.stringify(schema)));
  }
});

test("settings.json holds only known settings", () => {
  expect(
    v.parse(settingsDocumentSchema, {
      $schema: "./settings.schema.json",
      "editor.fontSize": 16,
      "appearance.theme": "nord",
      "spelling.words": ["Texfolia"],
    }),
  ).toEqual({
    $schema: "./settings.schema.json",
    "editor.fontSize": 16,
    "appearance.theme": "nord",
    "spelling.words": ["Texfolia"],
  });
  expect(v.safeParse(settingsDocumentSchema, {}).success).toBe(true);

  for (const bad of [
    { "editor.fontSize": 40 },
    { "editor.keymap": "nano" },
    { "spelling.words": ["two words"] },
    { "editor.unknown": true },
  ])
    expect(v.safeParse(settingsDocumentSchema, bad).success).toBe(false);
});

test("keybindings.json maps actions to chords, sequences, or null", () => {
  expect(
    v.parse(keybindingsDocumentSchema, {
      save: "Mod+Shift+S",
      newProject: ["G", "P"],
      cleanBuild: null,
    }),
  ).toEqual({ save: "Mod+Shift+S", newProject: ["G", "P"], cleanBuild: null });

  for (const bad of [
    { save: "Mod+K S" },
    { save: ["A"] },
    { save: ["A", "B", "C", "D", "E"] },
    { unknownAction: "Mod+S" },
  ])
    expect(v.safeParse(keybindingsDocumentSchema, bad).success).toBe(false);

  expect(new Set(shortcutActionIds).size).toBe(shortcutActionIds.length);
});
