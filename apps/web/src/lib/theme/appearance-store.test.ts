import { expect, test } from "bun:test";

import { appearanceStorageKey } from "#/lib/editor/themes/themes";

import { createAppearanceStore } from "./appearance-store";

function memoryStorage(failWrites = false) {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (failWrites) throw new Error("quota");
      values.set(key, value);
    },
  };
}

test("previews and drafts change the theme, and only a commit saves", () => {
  const storage = memoryStorage();
  const store = createAppearanceStore({ userId: "u", storage, dark: false });
  const initialTheme = store.getState().theme;

  expect(initialTheme.name).toBe("GitHub Light");
  expect(storage.values.has(appearanceStorageKey("u"))).toBe(true);

  store.getState().beginDraft();
  store.getState().preview({ kind: "theme", id: "githubDark" });

  expect(store.getState().theme.mode).toBe("dark");
  expect(store.getState().dirty).toBe(false);

  store.getState().preview(null);

  expect(store.getState().theme.name).toBe("GitHub Light");

  store.getState().choose({ kind: "theme", id: "githubDark" });

  expect(store.getState().dirty).toBe(true);
  expect(store.getState().saved.selection.kind).toBe("system");
  expect(store.getState().commitDraft()).toBe(true);
  expect(store.getState().dirty).toBe(false);

  const saved = JSON.parse(storage.values.get(appearanceStorageKey("u"))!);

  expect(saved.selection).toEqual({ kind: "theme", id: "githubDark" });
  expect(saved.preview.mode).toBe("dark");
});

test("derived fields keep their identity when unrelated state changes", () => {
  const store = createAppearanceStore({
    userId: "u",
    storage: memoryStorage(),
    dark: false,
  });
  const { theme, appearance } = store.getState();
  store.getState().beginDraft();
  store.getState().preview(null);
  store.getState().setDark(false);

  expect(store.getState().theme).toBe(theme);
  expect(store.getState().appearance).toBe(appearance);

  store.getState().setDark(true);

  expect(store.getState().theme.mode).toBe("dark");
});

test("a refused write keeps the draft and reports an error", () => {
  const store = createAppearanceStore({
    userId: "u",
    storage: memoryStorage(true),
    dark: false,
  });
  store.getState().beginDraft();
  store.getState().choose({ kind: "theme", id: "githubDark" });

  expect(store.getState().commitDraft()).toBe(false);
  expect(store.getState().error).toContain("could not be saved");
  expect(store.getState().dirty).toBe(true);
});
