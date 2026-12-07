import { expect, test } from "bun:test";

import { projectSettings } from "#/lib/projects/project-config";
import { createAppearanceStore } from "#/lib/theme/appearance-store";

import {
  createSettingsStore,
  draftOf,
  type ProjectConfigState,
  settingsDirty,
  type SettingsProject,
} from "./settings-store";
import { createSettingsStore as createPreferencesStore } from "./settings.functions";
import { fakeText } from "./settings.testing";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

function setup(project?: SettingsProject) {
  const storage = memoryStorage();
  const preferences = createPreferencesStore({
    userId: "u",
    texts: { settings: fakeText(), keybindings: fakeText() },
    cache: storage,
  });
  const appearance = createAppearanceStore({
    userId: "u",
    storage,
    dark: false,
  });
  const store = createSettingsStore({
    preferences,
    appearance,
    project,
  });
  return { store, preferences, appearance };
}

const project: SettingsProject = { id: "p", canWrite: true };

function projectConfig(edit: ProjectConfigState["edit"]): ProjectConfigState {
  return {
    text: undefined,
    config: undefined,
    problems: [],
    settings: projectSettings(undefined),
    edit,
    check: () => undefined,
    open: async () => {},
  };
}

test("a draft applies only on Apply, and Cancel discards it", async () => {
  const { store, preferences } = setup();
  store.getState().setOpen(true);
  const editor = { ...draftOf(store.getState()).editor, fontSize: 18 };
  store.getState().setDraft("editor", editor);

  expect(settingsDirty(store.getState())).toBe(true);
  expect(store.getState().preferences.editor.fontSize).toBe(13);

  store.getState().setOpen(false);

  expect(store.getState().closeGuard).toBe(true);
  expect(await store.getState().apply(true)).toBe(true);
  expect(store.getState().open).toBe(false);
  expect(preferences.get().editor.fontSize).toBe(18);
  expect(store.getState().preferences.editor.fontSize).toBe(18);
});

test("closing with appearance changes asks before discarding", () => {
  const { store, appearance } = setup();
  store.getState().setOpen(true);
  appearance.getState().choose({ kind: "theme", id: "githubDark" });
  store.getState().setOpen(false);

  expect(store.getState().closeGuard).toBe(true);

  store.getState().discard();

  expect(store.getState().open).toBe(false);
  expect(appearance.getState().dirty).toBe(false);
});

test("project settings are written to texfolia.toml, and failures show", async () => {
  const edits: unknown[] = [];
  const { store } = setup(project);
  store.getState().syncProjectConfig(
    projectConfig(async (path, value) => {
      if (value === "tectonic") throw new Error("offline");
      edits.push([path, value]);
    }),
  );
  await store.getState().setProjectConfig(["compile", "engine"], "xelatex");

  expect(edits).toEqual([[["compile", "engine"], "xelatex"]]);
  expect(settingsDirty(store.getState())).toBe(false);

  await store.getState().setProjectConfig(["compile", "engine"], "tectonic");

  expect(store.getState().error).toBe("Project settings: offline");
});

test("view-only projects keep their project settings unchanged", async () => {
  const edits: unknown[] = [];
  const { store } = setup({ ...project, canWrite: false });
  store
    .getState()
    .syncProjectConfig(projectConfig(async (...edit) => void edits.push(edit)));
  await store.getState().setProjectConfig(["compile", "engine"], "xelatex");

  expect(edits).toEqual([]);
  expect(store.getState().error).toContain("view access");
});

test("an untouched draft follows preferences saved elsewhere", async () => {
  const { store, preferences } = setup();
  store.getState().setOpen(true);
  await preferences.updateEditor({
    ...preferences.get().editor,
    wrapLines: false,
  });
  store.getState().sync(undefined);

  expect(draftOf(store.getState()).editor.wrapLines).toBe(false);
  expect(settingsDirty(store.getState())).toBe(false);
});
