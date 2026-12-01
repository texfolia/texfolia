import * as v from "valibot";

import {
  type AccountDocumentId,
  accountDocumentIds,
  documentText,
} from "./account-documents";
import {
  addPersonalWord,
  defaultSettings,
  type DocumentProblem,
  keybindingsDocument,
  type Settings,
  settingsDocument,
  settingsFromDocuments,
  settingsSchema,
} from "./settings.schema";

export type StorageApi = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * The live text of one of the account's documents. The browser backs it with
 * a Yjs document that the account's Durable Object syncs.
 */
export type AccountText = {
  /** The text, or "" until it has loaded from the server or the cache. */
  get(): string;
  subscribe(listener: () => void): () => void;
  /** Replaces the text with the fewest edits, so concurrent edits merge. */
  replace(next: string): Promise<void>;
};
export type AccountTexts = Record<AccountDocumentId, AccountText>;

/** Where the latest settings are cached, for the first paint. */
export const userSettingsStorageKey = (userId: string) =>
  `texfolia.settings.v3:${userId}`;

type Problems = Record<AccountDocumentId, DocumentProblem[]>;
const noProblems: Problems = { settings: [], keybindings: [] };

function readCache(cache: StorageApi, key: string) {
  try {
    const raw = cache.getItem(key);
    if (raw !== null) return v.parse(settingsSchema, JSON.parse(raw));
  } catch {
    // A cache that cannot be read is replaced once the documents load.
  }
  return defaultSettings;
}

function parseObject(text: string) {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected a JSON object.");
  return value as Record<string, unknown>;
}

/**
 * The user's settings: settings.json and keybindings.json read over the
 * defaults. Until the documents load, the copy cached in this browser applies.
 * Changes are written back as the fewest edits to each document's text.
 */
export function createSettingsStore({
  userId,
  texts,
  cache,
}: {
  userId: string;
  texts: AccountTexts;
  cache: StorageApi;
}) {
  const key = userSettingsStorageKey(userId);
  const listeners = new Set<() => void>();
  let snapshot = {
    value: readCache(cache, key),
    problems: noProblems,
    loaded: false,
  };

  function notify() {
    for (const listener of listeners) listener();
  }

  function remember(value: Settings) {
    try {
      cache.setItem(key, JSON.stringify(value));
    } catch {
      // The cache only speeds up the first paint.
    }
  }

  function refresh() {
    const settingsText = texts.settings.get();
    const keybindingsText = texts.keybindings.get();
    // The room always starts a document with "{}", so "" is still loading.
    if (!settingsText || !keybindingsText) return;
    const { settings, problems } = settingsFromDocuments(
      settingsText,
      keybindingsText,
    );
    const value =
      JSON.stringify(settings) === JSON.stringify(snapshot.value)
        ? snapshot.value
        : settings;
    const sameProblems =
      JSON.stringify(problems) === JSON.stringify(snapshot.problems);
    if (value === snapshot.value && sameProblems && snapshot.loaded) return;
    snapshot = {
      value,
      problems: sameProblems ? snapshot.problems : problems,
      loaded: true,
    };
    remember(value);
    notify();
  }

  const unsubscribe = accountDocumentIds.map((id) =>
    texts[id].subscribe(refresh),
  );
  refresh();

  async function write(next: Settings) {
    const parsed = v.parse(settingsSchema, next);
    const documents = {
      settings: (previous: Record<string, unknown>) =>
        settingsDocument(parsed, previous),
      keybindings: (previous: Record<string, unknown>) =>
        keybindingsDocument(parsed.shortcuts, previous),
    } satisfies Record<
      AccountDocumentId,
      (previous: Record<string, unknown>) => Record<string, unknown>
    >;
    const edits: [AccountDocumentId, string][] = [];
    for (const id of accountDocumentIds) {
      const current = texts[id].get();
      let previous: Record<string, unknown> = {};
      if (current)
        try {
          previous = parseObject(current);
        } catch {
          throw new Error(
            `${id}.json has errors. Fix them in Settings → JSON, then try again.`,
          );
        }
      const text = documentText(documents[id](previous));
      if (
        current &&
        JSON.stringify(previous) === JSON.stringify(parseObject(text))
      )
        continue;
      edits.push([id, text]);
    }
    snapshot = { ...snapshot, value: parsed };
    remember(parsed);
    notify();
    await Promise.all(edits.map(([id, text]) => texts[id].replace(text)));
  }

  return {
    get: () => snapshot.value,
    /** Entries of settings.json and keybindings.json that were ignored. */
    getProblems: () => snapshot.problems,
    /** Whether the documents have loaded, from the server or the cache. */
    isLoaded: () => snapshot.loaded,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    updateEditor(editor: Settings["editor"]) {
      return write({ ...snapshot.value, editor });
    },
    updateAppearance(appearance: Settings["appearance"]) {
      return write({ ...snapshot.value, appearance });
    },
    /** Adds a word to the personal dictionary immediately. */
    addWord(word: string) {
      return write({
        ...snapshot.value,
        spelling: {
          words: addPersonalWord(snapshot.value.spelling.words, word),
        },
      });
    },
    save(settings: Settings) {
      return write(settings);
    },
    destroy() {
      for (const stop of unsubscribe) stop();
      listeners.clear();
    },
  };
}
export type AccountSettingsStore = ReturnType<typeof createSettingsStore>;
