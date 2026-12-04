import { CollaborationConnection } from "#/lib/collaboration/connection";
import { CollaborativeFile } from "#/lib/collaboration/file";
import { formatChanges } from "#/lib/editor/latex/format";

import {
  type AccountDocumentId,
  accountDocumentIds,
} from "./account-documents";
import {
  type AccountSettingsStore,
  type AccountText,
  createSettingsStore,
  type StorageApi,
} from "./settings.functions";

// Cache keys and markers are per project; the account's documents use this.
const accountScope = "account";

function accountText(file: CollaborativeFile, listeners: Set<() => void>) {
  return {
    get: () => (file.getStatus().ready ? file.text.toString() : ""),
    subscribe(listener) {
      listeners.add(listener);
      const stop = file.subscribe(listener);
      return () => {
        listeners.delete(listener);
        stop();
      };
    },
    async replace(next) {
      // A browser that never synced must not start its own "{}", which would
      // merge with the room's into two objects.
      try {
        if (!file.text.length) await file.whenConnected();
        else await file.whenReady();
      } catch {
        throw new Error(
          "Your settings could not reach your account. Check your connection and try again.",
        );
      }
      const current = file.text.toString();
      if (current === next) return;
      file.doc.transact(() => {
        for (const change of formatChanges(current, next).reverse()) {
          file.text.delete(change.from, change.to - change.from);
          file.text.insert(change.from, change.insert);
        }
      });
    },
  } satisfies AccountText;
}

export type AccountSettings = {
  store: AccountSettingsStore;
  /** The Yjs documents, for the JSON editors. */
  files: Record<AccountDocumentId, CollaborativeFile>;
};

type Entry = AccountSettings & {
  holds: number;
  closing?: ReturnType<typeof setTimeout>;
  destroy: () => void;
};
const accounts = new Map<string, Entry>();

function open(userId: string, cache: StorageApi): Entry {
  const connection = new CollaborationConnection(
    accountScope,
    "/api/account/settings",
  );
  const files = {} as Record<AccountDocumentId, CollaborativeFile>;
  const texts = {} as Record<AccountDocumentId, AccountText>;
  for (const id of accountDocumentIds) {
    const listeners = new Set<() => void>();
    files[id] = new CollaborativeFile({
      projectId: accountScope,
      nodeId: id,
      userId,
      canWrite: true,
      connection,
      onChange: () => {
        for (const listener of listeners) listener();
      },
    });
    texts[id] = accountText(files[id], listeners);
  }
  const store = createSettingsStore({ userId, texts, cache });
  return {
    store,
    files,
    holds: 0,
    destroy() {
      store.destroy();
      for (const file of Object.values(files)) file.destroy();
      connection.destroy();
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
