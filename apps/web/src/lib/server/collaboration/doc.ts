import { diff3Merge, merge } from "node-diff3";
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

/** Merge an external revision against the saved ancestor of the live draft. */
export function mergeExternalDraft(
  live: string,
  saved: string,
  incoming: string,
): string | null {
  if (live === incoming || incoming === saved) return live;
  if (live === saved) return incoming;

  const merged: string[] = [];
  for (const region of diff3Merge(
    live.split(/(?<=\n)/),
    saved.split(/(?<=\n)/),
    incoming.split(/(?<=\n)/),
  )) {
    if (region.ok) {
      merged.push(region.ok.join(""));
      continue;
    }

    const { a, o, b } = region.conflict;
    const refined = merge([...a.join("")], [...o.join("")], [...b.join("")]);
    if (refined.conflict) return null;
    merged.push(refined.result.join(""));
  }
  return merged.join("");
}
