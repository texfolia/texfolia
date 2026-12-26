import type { S3Client } from "@aws-sdk/client-s3";
import { and, eq, isNull } from "drizzle-orm";

import {
  documentRoomName,
  projectRoomName,
  type TextEdit,
} from "#lib/server/collaboration/doc.ts";
import type {
  DocumentEdit,
  DocumentResult,
  EditResult,
} from "#lib/server/collaboration/room.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import {
  createProjectNode,
  ensureFolderPath,
  listProjectNodes,
  MissingSourceObject,
  normalizeRelativePath,
  readNodeText,
  saveNodeContent,
} from "#lib/server/projects/tree.ts";

type Failure = { ok: false; status: number; error: string };

/** Connects to a collaboration room by name. */
export async function collaborationRoom(name: string) {
  const [{ exports }, { getServerByName }] = await Promise.all([
    import("cloudflare:workers"),
    import("partyserver"),
  ]);
  return getServerByName(exports.ProjectCollaboration, name);
}

const documentRoom = (projectId: string, nodeId: string) =>
  collaborationRoom(documentRoomName(projectId, nodeId));

/**
 * Reads the current text of a file. Its live document has it while there are
 * edits that no build or Git operation has stored, and storage has it otherwise.
 */
export async function readDocument(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  node: { id: string; objectKey: string | null; draft: boolean },
): Promise<{ text: string; revision: string }> {
  if (node.draft) {
    const live: DocumentResult = await (
      await documentRoom(projectId, node.id)
    ).read();
    if (!live.ok) throw new Error(live.error);
    return { text: live.text, revision: live.revision };
  }
  try {
    const text = await readNodeText(sources, node.objectKey);
    return { text, revision: await sha256Hex(text) };
  } catch (error) {
    if (!(error instanceof MissingSourceObject)) throw error;
    // The file may have a newer revision than the one the caller listed.
    const [current] = await db
      .select({
        id: projectNode.id,
        objectKey: projectNode.objectKey,
        draft: projectNode.draft,
      })
      .from(projectNode)
      .where(and(eq(projectNode.id, node.id), isNull(projectNode.deletedAt)));
    if (!current || (current.objectKey === node.objectKey && !current.draft))
      throw error;
    return readDocument(db, sources, projectId, current);
  }
}

/** Changes the live document, or explains why the change no longer applies. */
export async function editDocument(
  projectId: string,
  nodeId: string,
  change: DocumentEdit,
): Promise<EditResult> {
  const room = await documentRoom(projectId, nodeId);
  return (await room.edit(change)) as EditResult;
}

/**
 * Computes a change from the current text and applies it. An edit that arrives
 * in between only means computing it again, so `revise` alone decides whether
 * the change still fits.
 */
export async function reviseDocument<Refusal extends Failure>(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  node: { id: string; objectKey: string | null; draft: boolean },
  revise: (text: string) => { ok: true; text: string } | Refusal,
): Promise<EditResult | Refusal> {
  let current = await readDocument(db, sources, projectId, node);
  for (;;) {
    const revised = revise(current.text);
    if (!revised.ok) return revised;
    const edited = await editDocument(projectId, node.id, {
      text: revised.text,
      revision: current.revision,
    });
    if (edited.ok || edited.status !== 409) return edited;
    const latest = await readDocument(db, sources, projectId, {
      ...node,
      draft: true,
    });
    if (latest.revision === current.revision) return edited;
    current = latest;
  }
}

/**
 * Creates a file, or replaces one whose `revision` the caller has read. Text is
 * replaced in its live document.
 */
export async function writeFile(
  db: Db,
  sources: S3Client,
  projectId: string,
  file: {
    path: string;
    content: string | Uint8Array;
    /** Null when the caller expects no file at this path. */
    revision: string | null;
  },
): Promise<
  | {
      ok: true;
      nodeId: string;
      path: string;
      revision: string;
      /** For text that was replaced. */
      undo?: TextEdit[];
    }
  | Failure
> {
  const path = normalizeRelativePath(file.path);
  if (!path) return { ok: false, status: 400, error: "Invalid file path" };
  const kind = typeof file.content === "string" ? "text" : "binary";
  const node = (await listProjectNodes(db, projectId)).find(
    (item) => item.path === path,
  );
  if (!node) {
    if (file.revision !== null)
      return { ok: false, status: 409, error: `${path} no longer exists.` };
    const folders = path.split("/");
    const name = folders.pop()!;
    const created = await createProjectNode(db, sources, projectId, {
      name,
      kind,
      parentId: await ensureFolderPath(db, projectId, folders.join("/")),
      content: file.content,
    });
    if (!created.ok) return created;
    return {
      ok: true,
      nodeId: created.node.id,
      path,
      revision: storedRevision(created.node),
    };
  }
  if (node.kind !== kind)
    return {
      ok: false,
      status: 409,
      error: `${path} is a ${node.kind === "folder" ? "folder" : `${node.kind} file`}.`,
    };
  if (file.revision === null)
    return { ok: false, status: 409, error: `${path} already exists.` };

  if (typeof file.content === "string") {
    const edited = await editDocument(projectId, node.id, {
      text: file.content,
      revision: file.revision,
    });
    if (!edited.ok) return edited;
    const { revision, undo } = edited;
    return { ok: true, nodeId: node.id, path, revision, undo };
  }
  if (storedRevision(node) !== file.revision)
    return {
      ok: false,
      status: 409,
      error: "The file changed since it was read. Read it again.",
    };
  const saved = await saveNodeContent(
    db,
    sources,
    projectId,
    node.id,
    file.content,
    "application/octet-stream",
    { expectedObjectKey: node.objectKey },
  );
  return saved.ok
    ? { ok: true, nodeId: node.id, path, revision: storedRevision(saved) }
    : saved;
}

/** Objects are named by the hash of their content. */
export function storedRevision({ objectKey }: { objectKey: string | null }) {
  return objectKey?.split("/").at(-1) ?? "";
}

/**
 * Stores the live text of every file that has unstored edits, so that builds
 * and Git read what collaborators see. Files without edits are not touched.
 */
export async function checkpointDrafts(
  db: Db,
  projectId: string,
): Promise<{ ok: true; stored: number } | Failure> {
  const drafts = (await listProjectNodes(db, projectId)).filter(
    ({ draft }) => draft,
  );
  const results = await Promise.all(
    drafts.map(async (node) => {
      const room = await documentRoom(projectId, node.id);
      const result = (await room.checkpoint()) as { ok: true } | Failure;
      return { node, result };
    }),
  );
  for (const { node, result } of results)
    if (!result.ok)
      return { ...result, error: `${node.path}: ${result.error}` };
  return { ok: true, stored: drafts.length };
}

/**
 * Brings live documents to the revisions Git wrote. Returns the files whose live
 * edits conflict with them, for someone to settle in the editor.
 */
export async function reconcileDocuments(
  projectId: string,
  files: { nodeId: string; path: string }[],
) {
  const settled = await Promise.all(
    files.map(async ({ nodeId }) =>
      (await documentRoom(projectId, nodeId)).revisionWritten(),
    ),
  );
  return files.flatMap(({ path }, i) => (settled[i] ? [] : [path]));
}

export async function resolveDraftConflict(
  projectId: string,
  nodeId: string,
  keep: "draft" | "saved",
) {
  await (await documentRoom(projectId, nodeId)).resolveConflict(keep);
}

/** Deletes the live documents of files that were deleted. */
export async function discardDocuments(projectId: string, nodeIds: string[]) {
  await Promise.all(
    nodeIds.map(async (nodeId) =>
      (await documentRoom(projectId, nodeId)).discard(),
    ),
  );
}

/** Tells everyone in the project to refresh what changed. */
export async function announce(
  projectId: string,
  change: "project-changed" | "reviews-changed",
) {
  try {
    const room = await collaborationRoom(projectRoomName(projectId));
    await room.announce(change);
  } catch (error) {
    // Clients also refresh when they reconnect or return to the tab.
    console.warn("Project change was not announced", projectId, error);
  }
}
