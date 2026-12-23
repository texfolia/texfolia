import { diff3Merge, merge } from "node-diff3";
import type * as Y from "yjs";

/** The room that follows a whole project rather than one of its documents. */
const PROJECT_ROOM = "project";

export function documentRoomName(projectId: string, nodeId: string) {
  return `${projectId}:${nodeId}`;
}

export function projectRoomName(projectId: string) {
  return documentRoomName(projectId, PROJECT_ROOM);
}

/** `nodeId` is null for the project's own room. */
export function parseRoomName(name: string) {
  const [projectId = "", nodeId = ""] = name.split(":");
  return { projectId, nodeId: nodeId === PROJECT_ROOM ? null : nodeId };
}

/** Marks a change that brings a document to a revision saved elsewhere. */
export const savedRevision = Symbol("saved-revision");

/**
 * Changes only the part of the text between the common start and end, so that
 * collaborators' cursors and concurrent edits outside it stay in place.
 */
export function replaceText(doc: Y.Doc, next: string, origin?: unknown) {
  const ytext = doc.getText("content");
  const current = ytext.toString();
  if (current === next) return;

  let start = 0;
  const shorter = Math.min(current.length, next.length);
  while (
    start < shorter &&
    current.charCodeAt(start) === next.charCodeAt(start)
  )
    start++;

  let endOld = current.length;
  let endNew = next.length;
  while (
    endOld > start &&
    endNew > start &&
    current.charCodeAt(endOld - 1) === next.charCodeAt(endNew - 1)
  ) {
    endOld--;
    endNew--;
  }

  doc.transact(() => {
    if (endOld > start) ytext.delete(start, endOld - start);
    if (endNew > start) ytext.insert(start, next.slice(start, endNew));
  }, origin);
}

export type TextEdit = { oldText: string; newText: string };

export type EditPlan =
  | {
      ok: true;
      changes: { from: number; to: number; insert: string }[];
      /** The whole text once the changes apply. */
      text: string;
    }
  | { ok: false; error: string };

/**
 * Finds the one place each edit applies to. All edits match the same text, so
 * none depends on another and either all of them apply or none do.
 */
export function planEdits(text: string, edits: TextEdit[]): EditPlan {
  const changes: { from: number; to: number; insert: string }[] = [];
  for (const { oldText, newText } of edits) {
    if (!oldText)
      return { ok: false, error: "An edit must name the text it replaces." };
    const from = text.indexOf(oldText);
    if (from === -1)
      return {
        ok: false,
        error: `The document no longer contains: ${excerpt(oldText)}`,
      };
    if (text.indexOf(oldText, from + 1) !== -1)
      return {
        ok: false,
        error: `More than one passage matches: ${excerpt(oldText)} Include more of the surrounding text.`,
      };
    changes.push({ from, to: from + oldText.length, insert: newText });
  }
  changes.sort((a, b) => a.from - b.from);
  if (changes.some((change, i) => i > 0 && change.from < changes[i - 1]!.to))
    return { ok: false, error: "The edits overlap." };
  return {
    ok: true,
    changes,
    text: changes.reduceRight(
      (next, { from, to, insert }) =>
        next.slice(0, from) + insert + next.slice(to),
      text,
    ),
  };
}

function excerpt(text: string) {
  return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
}

/** Merges a revision written outside the editor, such as by a Git pull. */
export function mergeExternalRevision(
  live: string,
  base: string,
  incoming: string,
): string | null {
  if (live === incoming || incoming === base) return live;
  if (live === base) return incoming;

  const merged: string[] = [];
  for (const region of diff3Merge(
    live.split(/(?<=\n)/),
    base.split(/(?<=\n)/),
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
