import { expect, test } from "bun:test";

import {
  createSettingsStore,
  userSettingsStorageKey,
} from "./settings.functions";
import { defaultSettings, settingsFromDocuments } from "./settings.schema";
import { fakeText, memoryStorage } from "./settings.testing";

function setup(settings = "{}\n", keybindings = "{}\n") {
  const texts = {
    settings: fakeText(settings),
    keybindings: fakeText(keybindings),
  };
  const cache = memoryStorage();
  const store = createSettingsStore({ userId: "u", texts, cache });
  return { texts, cache, store };
}

test("the documents hold only what differs from the defaults", async () => {
  const { texts, store } = setup();

  expect(store.get()).toEqual(defaultSettings);

  await store.save({
    ...defaultSettings,
    editor: { ...defaultSettings.editor, fontSize: 18, keymap: "vim" },
    shortcuts: { save: "Mod+Shift+S", newProject: ["G", "P"] },
    appearance: { selection: { kind: "theme", id: "nord" }, pdfMode: "match" },
  });

  expect(JSON.parse(texts.settings.get())).toEqual({
    "appearance.theme": "nord",
    "appearance.pdfMode": "match",
    "editor.fontSize": 18,
    "editor.keymap": "vim",
  });
  expect(JSON.parse(texts.keybindings.get())).toEqual({
    save: "Mod+Shift+S",
    newProject: ["G", "P"],
  });
  expect(texts.settings.get().endsWith("}\n")).toBe(true);

  // Back to the defaults leaves empty documents.
  await store.save(defaultSettings);

  expect(texts.settings.get()).toBe("{}\n");
  expect(texts.keybindings.get()).toBe("{}\n");
});

test("edits from another device apply, and $schema is kept", async () => {
  const { texts, store } = setup(
    '{\n  "$schema": "./settings.schema.json"\n}\n',
  );
  let notified = 0;
  store.subscribe(() => notified++);
  texts.settings.set(
    '{ "$schema": "./settings.schema.json", "editor.wrapLines": false }',
  );

  expect(store.get().editor.wrapLines).toBe(false);
  expect(notified).toBe(1);

  await store.addWord("Texfolia");

  expect(JSON.parse(texts.settings.get())).toEqual({
    $schema: "./settings.schema.json",
    "editor.wrapLines": false,
    "spelling.words": ["Texfolia"],
  });
});

test("invalid entries are reported and ignored; valid ones still apply", () => {
  const { store } = setup(
    '{ "editor.fontSize": 99, "editor.wrapLines": false, "nope": 1 }',
    '{ "save": "Mod+Shift+S", "bold": "Mod+K Mod+B", "unknown": "A" }',
  );

  expect(store.get().editor.wrapLines).toBe(false);
  expect(store.get().editor.fontSize).toBe(defaultSettings.editor.fontSize);
  expect(store.get().shortcuts).toEqual({ save: "Mod+Shift+S" });

  const problems = store.getProblems();

  expect(problems.settings.map(({ key }) => key)).toEqual([
    "editor.fontSize",
    "nope",
  ]);
  expect(problems.keybindings.map(({ key }) => key)).toEqual([
    "bold",
    "unknown",
  ]);
});

test("a document with a syntax error is not overwritten by the UI", async () => {
  const { texts, store } = setup("{ broken");

  expect(store.getProblems().settings).toHaveLength(1);
  expect(
    store.updateEditor({ ...store.get().editor, fontSize: 16 }),
  ).rejects.toThrow("settings.json has errors");
  expect(texts.settings.get()).toBe("{ broken");
});

test("the cache serves the first paint until the documents load", async () => {
  const cache = memoryStorage();
  const loaded = createSettingsStore({
    userId: "u",
    texts: {
      settings: fakeText('{ "editor.fontSize": 20 }'),
      keybindings: fakeText(),
    },
    cache,
  });

  expect(loaded.isLoaded()).toBe(true);
  expect(cache.values.has(userSettingsStorageKey("u"))).toBe(true);

  const settings = fakeText("");
  const loading = createSettingsStore({
    userId: "u",
    texts: { settings, keybindings: fakeText("") },
    cache,
  });

  expect(loading.isLoaded()).toBe(false);
  expect(loading.get().editor.fontSize).toBe(20);

  // Another account's cache is separate.
  const other = createSettingsStore({
    userId: "v",
    texts: { settings: fakeText(""), keybindings: fakeText("") },
    cache,
  });

  expect(other.get()).toEqual(defaultSettings);
});

test("settings.json round-trips every setting", () => {
  const { settings } = settingsFromDocuments(
    JSON.stringify({
      "appearance.theme": "system",
      "appearance.pdfMode": "original",
      "editor.fontSize": 11,
      "editor.wrapLines": false,
      "editor.keymap": "emacs",
      "editor.equationPreview": false,
      "editor.lintDelay": 300,
      "compile.onSave": false,
      "compile.fastPreview": false,
      "compile.afterIdle": 5,
      "spelling.words": ["a"],
    }),
    "{}",
  );

  expect(settings.editor).toEqual({
    fontSize: 11,
    wrapLines: false,
    keymap: "emacs",
    equationPreview: false,
    lintDelay: 300,
  });
  expect(settings.compile).toEqual({
    onSave: false,
    fastPreview: false,
    afterIdle: 5,
  });
  expect(settings.spelling.words).toEqual(["a"]);
});
