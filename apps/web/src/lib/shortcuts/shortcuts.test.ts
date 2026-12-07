import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  bindingKeyShortcuts,
  bindingLabel,
  bindingOf,
  defaultShortcuts,
  effectiveShortcuts,
  hotkeyOf,
  normalizeBinding,
  overrideShortcut,
  shortcutConflicts,
  shortcutIds,
  shortcutOverridesSchema,
  startsWithModifier,
  yieldsToKeymap,
} from "./shortcuts";

test("defaults are complete and free of conflicts on every platform", () => {
  expect(Object.keys(defaultShortcuts)).toEqual(shortcutIds);

  for (const platform of ["mac", "linux", "windows"] as const)
    expect(shortcutConflicts({}, platform)).toEqual([]);

  expect(shortcutConflicts({ sidebar: "Mod+B" }, "linux")).toContainEqual({
    first: "bold",
    second: "sidebar",
  });
});

test("the same binding can serve different pages", () => {
  expect(defaultShortcuts.quickOpen).toBe(defaultShortcuts.search);
  expect(shortcutConflicts({ compile: "Mod+P" }, "linux")).toContainEqual({
    first: "compile",
    second: "quickOpen",
  });
  // Settings opens from every page.
  expect(shortcutConflicts({ search: "Mod+," }, "linux")).toContainEqual({
    first: "settings",
    second: "search",
  });
});

test("only overrides are saved, so other actions follow new defaults", () => {
  const overrides = overrideShortcut({}, "compile", "Mod+Shift+P");

  expect(overrides).toEqual({ compile: "Mod+Shift+P" });
  expect(effectiveShortcuts(overrides).compile).toBe("Mod+Shift+P");
  expect(effectiveShortcuts(overrides).save).toBe("Mod+S");
  // Setting the default again removes the override.
  expect(overrideShortcut(overrides, "compile", "Mod+Shift+B")).toEqual({});
  // Null unassigns an action; an action without a default needs no override.
  expect(overrideShortcut({}, "save", null)).toEqual({ save: null });
  expect(effectiveShortcuts({ save: null }).save).toBe("");
  expect(overrideShortcut({}, "cleanBuild", null)).toEqual({});
});

test("saved overrides are validated", () => {
  expect(
    v.parse(shortcutOverridesSchema, {
      save: "Mod+Shift+S",
      newProject: ["G", "P"],
      compile: null,
    }),
  ).toEqual({ save: "Mod+Shift+S", newProject: ["G", "P"], compile: null });
  expect(v.safeParse(shortcutOverridesSchema, { save: "" }).success).toBe(
    false,
  );
  expect(v.safeParse(shortcutOverridesSchema, { nope: "Mod+S" }).success).toBe(
    false,
  );
  expect(
    v.safeParse(shortcutOverridesSchema, { save: ["A", "B", "C", "D", "E"] })
      .success,
  ).toBe(false);
});

test("hotkeys and the app's bindings convert both ways", () => {
  expect(bindingOf(["Mod+K", "S"])).toBe("Mod+K S");
  expect(bindingOf("Control+PageDown")).toBe("Ctrl+PageDown");
  expect(bindingOf("Shift+Mod+s" as never)).toBe("Mod+Shift+S");
  expect(bindingOf(null)).toBe("");
  expect(hotkeyOf("Mod+K S")).toEqual(["Mod+K", "S"]);
  expect(hotkeyOf("Ctrl+PageDown")).toBe("Control+PageDown");
  expect(hotkeyOf("")).toBeNull();
});

test("bindings are shown as each platform writes them", () => {
  expect(bindingLabel("Mod+Shift+P", true)).toBe("⇧⌘P");
  expect(bindingLabel("Mod+Shift+P", false)).toBe("Ctrl+Shift+P");
  expect(bindingLabel("Mod+K S", false)).toBe("Ctrl+K S");
  expect(bindingLabel("Ctrl+PageDown", true)).toBe("⌃PgDn");
  expect(bindingLabel("", true)).toBe("");
  expect(bindingKeyShortcuts("Mod+Alt+B", true)).toBe("Meta+Alt+B");
  expect(bindingKeyShortcuts("Mod+S", false)).toBe("Control+S");
  expect(bindingKeyShortcuts("Mod+K S", false)).toBeUndefined();
});

test("conflicts include prefix sequences and explicit platform modifiers", () => {
  expect(shortcutConflicts({ search: "N" }, "linux").length).toBeGreaterThan(0);
  expect(
    shortcutConflicts({ sidebar: "Control+B" }, "linux").length,
  ).toBeGreaterThan(0);
  // Control is not Command on macOS.
  expect(shortcutConflicts({ sidebar: "Control+B" }, "mac")).toEqual([]);
});

test("recorded chords normalize and malformed input is rejected", () => {
  expect(normalizeBinding("Shift+Mod+s")).toBe("Mod+Shift+S");
  expect(normalizeBinding("n p")).toBe("N P");
  expect(normalizeBinding("Mod+Mod+S")).toBeNull();
  expect(normalizeBinding("Shift")).toBeNull();
  expect(normalizeBinding("N P A B C")).toBeNull();
});

test("save defaults follow VS Code and Clean build starts unassigned", () => {
  expect(defaultShortcuts.save).toBe("Mod+S");
  expect(defaultShortcuts.saveWithoutCompiling).toBe("Mod+K S");
  expect(defaultShortcuts.compile).toBe("Mod+Shift+B");
  expect(defaultShortcuts.shortcuts).toBe("Mod+K Mod+S");
  expect(defaultShortcuts.cleanBuild).toBe("");
});

test("modifier-led sequences run while typing; plain first keys do not", () => {
  expect(startsWithModifier("Mod+K S")).toBe(true);
  expect(startsWithModifier("Alt+Shift+F")).toBe(true);
  expect(startsWithModifier("Shift+F")).toBe(false);
  expect(startsWithModifier("N P")).toBe(false);
  expect(startsWithModifier("")).toBe(false);
});

test("Vim and Emacs take their keys in the editor, except protected actions", () => {
  const yields = (
    action: Parameters<typeof yieldsToKeymap>[0],
    keymap: Parameters<typeof yieldsToKeymap>[2],
    mac = false,
  ) => yieldsToKeymap(action, defaultShortcuts[action], keymap, mac);

  // Mod+B is Vim's page up and Emacs's backward-char off macOS.
  expect(yields("bold", "vim")).toBe(true);
  expect(yields("bold", "emacs")).toBe(true);
  expect(yields("bold", "default")).toBe(false);
  // Command never reaches either keymap.
  expect(yields("bold", "vim", true)).toBe(false);
  // Emacs's C-k (kill line) starts Mod+K sequences.
  expect(yields("saveWithoutCompiling", "emacs")).toBe(true);
  expect(yields("saveWithoutCompiling", "vim")).toBe(false);
  // Alt+Shift+F is Emacs's select-word-forward on every platform.
  expect(yields("format", "emacs", true)).toBe(true);

  // Save, compile, and tab switching always win, even over Emacs's C-s.
  for (const action of ["save", "compile", "nextTab", "previousTab"] as const)
    expect(yields(action, "emacs")).toBe(false);

  // Explicit Ctrl bindings collide on macOS too.
  expect(yieldsToKeymap("search", "Ctrl+P", "emacs", true)).toBe(true);
  expect(yieldsToKeymap("search", "", "emacs", false)).toBe(false);
});
