import type * as Y from "yjs";

export function collaborationRoomName(
  projectId: string,
  nodeId: string,
): string {
  return `${projectId}:${nodeId}`;
}

export function parseCollaborationRoomName(
  roomName: string,
): { projectId: string; nodeId: string } | null {
  const idx = roomName.indexOf(":");
  if (idx <= 0 || idx === roomName.length - 1) return null;
  return {
    projectId: roomName.slice(0, idx),
    nodeId: roomName.slice(idx + 1),
  };
}

/**
 * Applies an external full-text write (from Git, MCP, REST, or suggestion
 * accept) to a Yjs `Y.Text` with a minimal common-prefix/suffix diff so
 * concurrent collaborator cursors and edits converge cleanly.
 */
export function applyExternalTextToYDoc(doc: Y.Doc, nextText: string): boolean {
  const ytext = doc.getText("content");
  const current = ytext.toString();
  if (current === nextText) return false;

  let start = 0;
  const minLen = Math.min(current.length, nextText.length);
  while (
    start < minLen &&
    current.charCodeAt(start) === nextText.charCodeAt(start)
  ) {
    start++;
  }

  let endOld = current.length;
  let endNew = nextText.length;
  while (
    endOld > start &&
    endNew > start &&
    current.charCodeAt(endOld - 1) === nextText.charCodeAt(endNew - 1)
  ) {
    endOld--;
    endNew--;
  }

  doc.transact(() => {
    if (endOld > start) ytext.delete(start, endOld - start);
    if (endNew > start) ytext.insert(start, nextText.slice(start, endNew));
  }, "external-write");

  return true;
}

/**
 * Decide how a committed saved revision should land on the live draft.
 * Unsaved live edits that overlap a different saved write are a conflict.
 */
export function resolveExternalDraftWrite(
  live: string,
  saved: string,
  incoming: string,
): "apply" | "noop" | "conflict" {
  if (live === incoming) return "noop";
  if (live === saved) return "apply";
  if (incoming === saved) return "noop";
  return "conflict";
}
