import { CollaborationConnection } from "#/lib/collaboration/connection";
import { CollaborativeFile } from "#/lib/collaboration/file";
import { formatChanges } from "#/lib/editor/latex/format-changes";

import {
  type AccountDocumentId,
  accountDocumentIds,
} from "./account-documents";

// Cache keys and markers are per project; the account's documents use this.
const accountScope = "account";

async function replaceText(file: CollaborativeFile, next: string) {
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
}

/**
 * Connects the account's settings.json and keybindings.json, as Yjs
 * documents the account's Durable Object syncs. `changed` hears when a
 * document's text or status may have changed.
 */
export function connectAccountDocuments(
  userId: string,
  changed: (id: AccountDocumentId) => void,
) {
  const connection = new CollaborationConnection(
    accountScope,
    "/api/account/settings",
  );
  const files = {} as Record<AccountDocumentId, CollaborativeFile>;
  const stops: (() => void)[] = [];
  for (const id of accountDocumentIds) {
    files[id] = new CollaborativeFile({
      projectId: accountScope,
      nodeId: id,
      userId,
      canWrite: true,
      connection,
      onChange: () => changed(id),
    });
    stops.push(files[id].subscribe(() => changed(id)));
  }
  return {
    files,
    /** The text, or "" until it has loaded from the server or the cache. */
    text: (id: AccountDocumentId) =>
      files[id].getStatus().ready ? files[id].text.toString() : "",
    replace: (id: AccountDocumentId, next: string) =>
      replaceText(files[id], next),
    destroy() {
      for (const stop of stops) stop();
      for (const file of Object.values(files)) file.destroy();
      connection.destroy();
    },
  };
}

export type AccountDocuments = ReturnType<typeof connectAccountDocuments>;
