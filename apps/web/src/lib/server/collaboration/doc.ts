import { diffLines } from "diff";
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

type TextChange = { from: number; to: number; insert: string };

export type EditPlan =
  | {
      ok: true;
      changes: TextChange[];
      /** The whole text once the changes apply. */
      text: string;
    }
  | { ok: false; error: string };

/**
 * Finds the one place each edit applies to. All edits match the same text, so
 * none depends on another and either all of them apply or none do.
 */
export function planEdits(text: string, edits: TextEdit[]): EditPlan {
  const changes: TextChange[] = [];
  for (const { oldText, newText } of edits) {
    if (!oldText) {
      // An empty document has no text to name.
      if (text)
        return { ok: false, error: "An edit must name the text it replaces." };
      changes.push({ from: 0, to: 0, insert: newText });
      continue;
    }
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
  return { ok: true, changes, text: applyChanges(text, changes) };
}

/** Changes are in order and do not overlap. */
function applyChanges(text: string, changes: TextChange[]) {
  return changes.reduceRight(
    (next, { from, to, insert }) =>
      next.slice(0, from) + insert + next.slice(to),
    text,
  );
}

/** The lines that differ, or everything when most of the text does. */
export function changedLines(text: string, next: string): TextChange[] {
  const parts = diffLines(text, next, { maxEditLength: 2000 });
  if (!parts) return [{ from: 0, to: text.length, insert: next }];
  const changes: TextChange[] = [];
  let at = 0;
  let open: TextChange | null = null;
  for (const { added, removed, value } of parts) {
    if (!added && !removed) {
      at += value.length;
      open = null;
      continue;
    }
    if (!open) changes.push((open = { from: at, to: at, insert: "" }));
    if (added) open.insert += value;
    else open.to = at += value.length;
  }
  return changes;
}

/** A passage this long is taken to be the same one wherever it is found. */
const DISTINCT_LENGTH = 24;

/**
 * The edits that take changes to `text` back later. Each names what the change
 * left behind, with as much around it as makes it the only match. If someone
 * edits or deletes that passage, the edit finds nothing and changes nothing.
 */
export function undoEdits(text: string, changes: TextChange[]): TextEdit[] {
  const next = applyChanges(text, changes);
  for (let margin = 0; ; margin += Math.max(8, margin >> 1)) {
    const passages: Record<"from" | "to" | "nextFrom" | "nextTo", number>[] =
      [];
    let shift = 0;
    for (const { from, to, insert } of changes) {
      const nextFrom = from + shift;
      const nextTo = nextFrom + insert.length;
      shift += insert.length - (to - from);
      const start = outside(text, from - margin, -1);
      const end = outside(text, to + margin, 1);
      const last = passages.at(-1);
      if (last && start <= last.to) {
        last.to = end;
        last.nextTo = nextTo + (end - to);
      } else
        passages.push({
          from: start,
          to: end,
          nextFrom: nextFrom - (from - start),
          nextTo: nextTo + (end - to),
        });
    }
    const edits = passages.map((passage) => ({
      oldText: next.slice(passage.nextFrom, passage.nextTo),
      newText: text.slice(passage.from, passage.to),
    }));
    if (
      margin > text.length + next.length ||
      edits.every(
        ({ oldText }) =>
          oldText.length >= DISTINCT_LENGTH &&
          next.indexOf(oldText) === next.lastIndexOf(oldText),
      )
    )
      return edits;
  }
}

/** Keeps an offset within the text, and off the middle of a character. */
function outside(text: string, offset: number, direction: 1 | -1) {
  const at = Math.max(0, Math.min(offset, text.length));
  const code = text.charCodeAt(at);
  return code >= 0xdc00 && code <= 0xdfff && at > 0 ? at + direction : at;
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
