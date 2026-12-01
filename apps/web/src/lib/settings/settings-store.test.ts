import { expect, test } from "bun:test";

import { createAppearanceStore } from "#/lib/theme/appearance-store";

import {
  createSettingsStore,
  draftOf,
  type ProjectSettingsApi,
  settingsDirty,
  type SettingsProject,
} from "./settings-store";
import { createSettingsStore as createPreferencesStore } from "./settings.functions";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}
const noEvents = {
  addEventListener() {},
  removeEventListener() {},
};

function setup(project?: SettingsProject, api?: Partial<ProjectSettingsApi>) {
  const storage = memoryStorage();
  const preferences = {
    ...createPreferencesStore({
      storage,
      storageEventApi: noEvents,
      userId: "u",
    }),
    warning: null,
  };
  const appearance = createAppearanceStore({
    userId: "u",
    storage,
    dark: false,
  });
  const projectApi: ProjectSettingsApi = {
    formatting: async (_id, formatting) => formatting,
    spelling: async (_id, language) => language,
    engine: async (_id, engine) => engine,
    ...api,
  };
  const store = createSettingsStore({
    preferences,
    appearance,
    project,
    projectApi,
  });
  return { store, preferences, appearance };
}

const project: SettingsProject = {
  id: "p",
  canWrite: true,
  formatting: { indent: 2, wrap: true, width: 80 },
  spelling: "en-US",
  engine: "pdflatex",
  setMainFile: async () => {},
};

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

test("project settings save through the injected API and report failures", async () => {
  const { store } = setup(project, {
    engine: async () => {
      throw new Error("offline");
    },
  });
  store.getState().setOpen(true);
  store.getState().setDraftFormatting({ indent: 4, wrap: false, width: 100 });
  store.getState().setDraftEngine("xelatex");
  expect(await store.getState().apply()).toBe(false);
  expect(store.getState().formatting).toEqual({
    indent: 4,
    wrap: false,
    width: 100,
  });
  expect(store.getState().error).toBe("Compiler: offline");
});

test("view-only projects keep their drafts unchanged", () => {
  const { store } = setup({ ...project, canWrite: false });
  store.getState().setDraftEngine("xelatex");
  expect(store.getState().draftEngine).toBe("pdflatex");
});

test("an untouched draft follows preferences saved elsewhere", () => {
  const { store, preferences } = setup();
  store.getState().setOpen(true);
  preferences.updateEditor({ ...preferences.get().editor, wrapLines: false });
  store.getState().sync(undefined);
  expect(draftOf(store.getState()).editor.wrapLines).toBe(false);
  expect(settingsDirty(store.getState())).toBe(false);
});
