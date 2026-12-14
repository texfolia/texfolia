import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";

import {
  clearCollaborationCaches,
  stopDocumentCaching,
} from "~/features/collaboration/cache";
import { CollaborationConnection } from "~/features/collaboration/connection";
import { CollaborativeDocuments } from "~/features/collaboration/documents";
import { CollaborativeFile } from "~/features/collaboration/file";
import { authClient } from "~/lib/auth/client";

let file: CollaborativeFile | undefined;
let documents: CollaborativeDocuments | undefined;
const releases = new Map<string, () => void>();
const closedValues: Record<string, string> = {};
let blocker: IDBDatabase | undefined;
const api = {
  // The account menu's sign-out, without the settings documents it also closes.
  async signOut(userId: string) {
    const { error } = await authClient.signOut();
    if (error) throw new Error("Could not sign out. Try again.");
    stopDocumentCaching();
    await clearCollaborationCaches(userId);
  },
  async seed(name: string, value: string) {
    const doc = new Y.Doc();
    const persistence = new IndexeddbPersistence(name, doc);
    await persistence.whenSynced;
    doc.getText("source").insert(0, value);
    await persistence.set("initialized", 1);
    await persistence.destroy();
    doc.destroy();
  },
  async open(userId: string) {
    file = new CollaborativeFile({
      userId,
      projectId: "project",
      nodeId: "node",
      canWrite: true,
      connection: new CollaborationConnection("project"),
      onChange: () => {},
    });
    await file.whenConnected();
  },
  openProject(userId: string, textIds: string[]) {
    documents = new CollaborativeDocuments({
      userId,
      projectId: "project",
      closeDelayMs: 200,
      onChange: () => {},
      onSaved: () => {},
      onClose: (id, file) => (closedValues[id] = file.text.toString()),
      onDocuments: () => {},
    });
    documents.update({
      textIds: new Set(textIds),
      deleted: new Set(),
      canWrite: true,
    });
  },
  hold(id: string) {
    if (documents) releases.set(id, documents.hold(id));
  },
  release: (id: string) => releases.get(id)?.(),
  edit: (id: string, value: string) =>
    documents?.edit(id, (file) => file.replace(value)),
  documents: () =>
    [...(documents?.snapshot() ?? [])].map(([id, file]) => ({
      id,
      connected: file.getStatus().connected,
      value: file.text.toString(),
    })),
  async synchronized() {
    return [...((await documents?.synchronize())?.keys() ?? [])];
  },
  closedValues: () => closedValues,
  markers: () =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith("texfolia.unsynced."))
      .sort(),
  replace: (value: string) => file?.replace(value),
  value: () => file?.text.toString(),
  connected: () => file?.getStatus().connected,
  async read(name: string) {
    const doc = new Y.Doc();
    const persistence = new IndexeddbPersistence(name, doc);
    await persistence.whenSynced;
    const value = doc.getText("source").toString();
    await persistence.destroy();
    doc.destroy();
    return value;
  },
  names: async () =>
    (await indexedDB.databases()).map(({ name }) => name).sort(),
  block: (name: string) =>
    new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => {
        blocker = request.result;
        resolve();
      };
      request.onerror = () => reject(request.error);
    }),
  unblock: () => blocker?.close(),
};
Object.assign(window, { cacheTest: api });
export type CacheTestApi = typeof api;
