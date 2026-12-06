import type { CollaborativeFile } from "#/lib/collaboration/file";
import { whenIdle } from "#/lib/idle";

import {
  type AccountDocumentId,
  accountDocumentIds,
} from "./account-documents";
import type { AccountDocuments } from "./account-settings.sync";
import {
  type AccountSettingsStore,
  type AccountText,
  createSettingsStore,
  type StorageApi,
} from "./settings.functions";

export type AccountSettings = {
  store: AccountSettingsStore;
  /**
   * The Yjs documents, for the JSON editors. They load after the page, so
   * pages that only read settings don't wait for Yjs.
   */
  documents(): Promise<Record<AccountDocumentId, CollaborativeFile>>;
};

type Entry = AccountSettings & {
  holds: number;
  closing?: ReturnType<typeof setTimeout>;
  destroy: () => void;
};
const accounts = new Map<string, Entry>();

function open(userId: string, cache: StorageApi): Entry {
  const listeners = Object.fromEntries(
    accountDocumentIds.map((id) => [id, new Set<() => void>()]),
  ) as Record<AccountDocumentId, Set<() => void>>;
  let live: AccountDocuments | undefined;
  let loading: Promise<AccountDocuments> | undefined;
  let destroyed = false;
  // Until the documents load, the store reads the copy this browser cached.
  // A load that fails, as offline, is tried again by the next write or JSON
  // editor.
  const load = () => {
    if (loading) return loading;
    const started = import("./account-settings.sync").then(
      ({ connectAccountDocuments }) => {
        if (destroyed) throw new Error("Your settings were closed.");
        live = connectAccountDocuments(userId, (id) => {
          for (const listener of listeners[id]) listener();
        });
        return live;
      },
    );
    loading = started;
    started.catch(() => {
      if (loading === started) loading = undefined;
    });
    return started;
  };
  const texts = Object.fromEntries(
    accountDocumentIds.map((id): [AccountDocumentId, AccountText] => [
      id,
      {
        get: () => live?.text(id) ?? "",
        subscribe(listener) {
          listeners[id].add(listener);
          return () => {
            listeners[id].delete(listener);
          };
        },
        async replace(next) {
          let documents: AccountDocuments;
          try {
            documents = await load();
          } catch {
            throw new Error(
              "Your settings could not reach your account. Check your connection and try again.",
            );
          }
          await documents.replace(id, next);
        },
      },
    ]),
  ) as Record<AccountDocumentId, AccountText>;
  const store = createSettingsStore({ userId, texts, cache });
  const cancelIdle = whenIdle(() => void load().catch(() => {}));
  return {
    store,
    documents: async () => (await load()).files,
    holds: 0,
    destroy() {
      destroyed = true;
      cancelIdle();
      store.destroy();
      live?.destroy();
    },
  };
}

function browserStorage(): StorageApi {
  try {
    return window.localStorage;
  } catch {
    const values = new Map<string, string>();
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
      removeItem: (key) => void values.delete(key),
    };
  }
}

/**
 * The signed-in user's settings, shared by every provider on the page. Call
 * the returned release when done; the documents stay connected briefly in case
 * the next page needs them too.
 */
export function holdAccountSettings(userId: string) {
  let entry = accounts.get(userId);
  if (!entry) {
    entry = open(userId, browserStorage());
    accounts.set(userId, entry);
  }
  const held = entry;
  clearTimeout(held.closing);
  held.holds++;
  let released = false;
  return {
    account: held as AccountSettings,
    release() {
      if (released) return;
      released = true;
      if (--held.holds) return;
      held.closing = setTimeout(() => {
        if (held.holds || accounts.get(userId) !== held) return;
        accounts.delete(userId);
        held.destroy();
      }, 5000);
    },
  };
}

/**
 * Closes the user's settings documents in this tab now, as signing out does.
 * Their caches are then deleted without this tab reacting to it, which would
 * start a second navigation.
 */
export function closeAccountSettings(userId: string) {
  const entry = accounts.get(userId);
  if (!entry) return;
  accounts.delete(userId);
  clearTimeout(entry.closing);
  entry.destroy();
}
