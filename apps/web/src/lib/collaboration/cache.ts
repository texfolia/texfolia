import { projectDockLayoutPrefix } from "~/lib/projects/dock-layout-storage";

export function collaborationCachePrefix(userId: string) {
  return `texfolia.yjs.${userId}.`;
}

let cachingStopped = false;
export function documentCachingStopped() {
  return cachingStopped;
}
export function stopDocumentCaching() {
  cachingStopped = true;
}

function unsyncedPrefix(userId: string) {
  return `texfolia.unsynced.${userId}.`;
}

export type DocumentId = { userId: string; projectId: string; nodeId: string };

function projectPrefix({ userId, projectId }: Omit<DocumentId, "nodeId">) {
  return `${unsyncedPrefix(userId)}${projectId}.`;
}

function storageKeys() {
  try {
    return Object.keys(localStorage);
  } catch {
    return [];
  }
}

/** The key that marks a document's unsynced edits from one client. */
export function unsyncedMarker(document: DocumentId, clientId: number) {
  return `${projectPrefix(document)}${document.nodeId}.${clientId}`;
}

/** Writes the marker to localStorage, which blocks, so once per marker. */
export function markUnsynced(document: DocumentId, clientId: number) {
  const marker = unsyncedMarker(document, clientId);
  try {
    localStorage.setItem(marker, "1");
  } catch {
    // The edit is still cached, and merges the next time its file is opened.
  }
  return marker;
}

export function unsyncedMarkers(document: DocumentId) {
  const prefix = `${projectPrefix(document)}${document.nodeId}.`;
  return storageKeys().filter((key) => key.startsWith(prefix));
}

export function removeMarkers(markers: Iterable<string>) {
  try {
    for (const marker of markers) localStorage.removeItem(marker);
  } catch {
    // A leftover marker only makes the next session check that document again.
  }
}

export function unsyncedDocuments(project: Omit<DocumentId, "nodeId">) {
  const prefix = projectPrefix(project);
  return new Set(
    storageKeys().flatMap((key) => {
      const nodeId = key.startsWith(prefix)
        ? key.slice(prefix.length).split(".")[0]
        : "";
      return nodeId ? [nodeId] : [];
    }),
  );
}

/** Deletes the user's local document copies and layouts, as signing out does. */
export async function clearCollaborationCaches(userId: string) {
  // Let documents closed just before this finish closing their databases.
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    await deleteCaches(userId);
  } catch {
    throw new Error(
      "You are signed out, but local document copies could not be removed. Close other Texfolia tabs and choose Sign out to retry. If this continues, clear Texfolia’s site data in your browser.",
    );
  }
}

async function deleteCaches(userId: string) {
  const databases =
    typeof indexedDB === "undefined" ? [] : await indexedDB.databases();
  const prefix = collaborationCachePrefix(userId);
  await Promise.all(
    databases.flatMap(({ name }) =>
      name?.startsWith(prefix)
        ? [
            new Promise<void>((resolve, reject) => {
              const request = indexedDB.deleteDatabase(name);
              request.onsuccess = () => resolve();
              request.onerror = () => reject(request.error);
              request.onblocked = () =>
                reject(
                  new Error("Local document cache is open in another tab."),
                );
            }),
          ]
        : [],
    ),
  );
  const dockPrefix = projectDockLayoutPrefix(userId);
  const legacyLayoutPrefix = `texfolia.workspace.layout.v1:${userId}:`;
  const recentKey = `texfolia.recent-projects.v1:${userId}`;
  for (const key of Object.keys(localStorage)) {
    if (
      key.startsWith(unsyncedPrefix(userId)) ||
      key.startsWith(dockPrefix) ||
      key.startsWith(legacyLayoutPrefix) ||
      key === recentKey ||
      (key.startsWith("texfolia.project.") && key.endsWith(".sources"))
    )
      localStorage.removeItem(key);
  }
}
