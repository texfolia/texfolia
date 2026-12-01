import { expect, test } from "bun:test";

import {
  editorKeymaps as contractKeymaps,
  shortcutActionIds,
  themeIds,
} from "@texfolia/contracts/settings";

import { editorKeymaps } from "#/lib/editor/keymaps/keymaps";
import { themeCatalog } from "#/lib/editor/themes/themes";
import { shortcutIds } from "#/lib/shortcuts/shortcuts";

// settings.json and keybindings.json name these; the schemas must list them all.
test("the settings contracts match the app's themes, keymaps and actions", () => {
  expect([...themeIds].sort()).toEqual(
    themeCatalog.map((theme) => theme.id).sort(),
  );
  expect([...contractKeymaps]).toEqual([...editorKeymaps]);
  expect([...shortcutActionIds].sort()).toEqual([...shortcutIds].sort());
});
