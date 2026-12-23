import type { S3Client } from "@aws-sdk/client-s3";
import * as v from "valibot";

import {
  applyExternalTextToYDoc,
  collaborationRoomName,
  parseCollaborationRoomName,
} from "#lib/server/collaboration/doc.ts";
import type { Db } from "#lib/server/db/index.ts";
import {
  listProjectNodes,
  readNodeText,
  saveNodeContent,
} from "#lib/server/projects/tree.ts";

export {
  applyExternalTextToYDoc,
  collaborationRoomName,
  parseCollaborationRoomName,
};

const draftSchema = v.object({ text: v.string(), base: v.string() });

/**
 * Pushes a committed external write (REST, Git, MCP, suggestion accept, or
 * `texfolia.toml` update) into the active PartyServer Yjs room so open editor
 * sessions converge immediately.
 */
export async function notifyCollaborationExternalWrite(
  platformEnv: Cloudflare.Env | undefined,
  projectId: string,
  nodeId: string,
  text: string,
): Promise<void> {
  const ns = platformEnv?.COLLABORATION;
  if (!ns) return;
  try {
    const stub = ns.getByName(collaborationRoomName(projectId, nodeId));
    const response = await stub.fetch(
      new Request("https://internal/external-write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      }),
    );
    if (response.status === 409) {
      console.warn(
        "[collaboration] live draft conflicted with a saved revision",
      );
    }
    await notifyProjectChanged(platformEnv, projectId);
  } catch (err) {
    console.warn("[collaboration] external write sync failed:", err);
  }
}

export class DraftRevisionConflict extends Error {
  constructor(path: string) {
    super(`The live draft for ${path} conflicts with its saved revision.`);
  }
}

/**
 * Persist a text revision, then merge it into the live Yjs draft.
 * Agent, MCP, REST, and accepted suggestions share this path.
 * A live conflict keeps the unsaved draft and still records the saved revision.
 */
export async function commitLiveProjectText(opts: {
  bindings: App.Locals["bindings"];
  db: Db;
  sources: S3Client;
  projectId: string;
  nodeId: string;
  content: string;
  expectedObjectKey?: string | null;
}): Promise<
  | { ok: true; objectKey: string; sizeBytes: number; updatedAt: Date }
  | { ok: false; status: number; error: string }
> {
  return saveNodeContent(
    opts.db,
    opts.sources,
    opts.projectId,
    opts.nodeId,
    opts.content,
    "text/plain; charset=utf-8",
    {
      expectedObjectKey: opts.expectedObjectKey,
      onExternalWrite: (nodeId, text) =>
        notifyCollaborationExternalWrite(
          opts.bindings,
          opts.projectId,
          nodeId,
          text,
        ),
    },
  );
}

/**
 * Persist the latest synchronized Yjs drafts as saved revisions so save,
 * compile and Git operate on the same source collaborators currently see.
 */
export async function checkpointProjectDrafts(opts: {
  bindings: App.Locals["bindings"];
  db: Db;
  sources: S3Client;
  projectId: string;
  nodeId?: string;
}) {
  const revisions: {
    nodeId: string;
    objectKey: string | null;
    text: string;
  }[] = [];
  const namespace = opts.bindings?.COLLABORATION;
  if (!namespace) return revisions;

  const nodes = await listProjectNodes(opts.db, opts.projectId);
  let changed = false;
  for (const node of nodes) {
    if (node.kind !== "text") continue;
    if (opts.nodeId && node.id !== opts.nodeId) continue;
    const room = namespace.getByName(
      collaborationRoomName(opts.projectId, node.id),
    );
    const payload = await readDraft(room, node);
    const saved = await readNodeText(opts.sources, node.objectKey);
    if (payload.text === saved && payload.base === saved) {
      revisions.push({
        nodeId: node.id,
        objectKey: node.objectKey,
        text: saved,
      });
      continue;
    }
    if (payload.base !== saved && payload.text !== saved) {
      // The room may have missed this revision. Offer it again so it merges or
      // asks the editors to choose.
      await notifyCollaborationExternalWrite(
        opts.bindings,
        opts.projectId,
        node.id,
        saved,
      );
      throw new DraftRevisionConflict(node.path);
    }
    let objectKey = node.objectKey;
    if (payload.text !== saved) {
      const written = await saveNodeContent(
        opts.db,
        opts.sources,
        opts.projectId,
        node.id,
        payload.text,
        "text/plain; charset=utf-8",
        { expectedObjectKey: node.objectKey },
      );
      if (!written.ok) {
        if (written.status === 409) throw new DraftRevisionConflict(node.path);
        throw new Error(written.error);
      }
      objectKey = written.objectKey;
      changed = true;
    }
    await setDraftBase(room, node.path, payload.base, payload.text);
    revisions.push({ nodeId: node.id, objectKey, text: payload.text });
  }
  if (changed) await notifyProjectChanged(opts.bindings, opts.projectId);
  return revisions;
}

async function readDraft(
  room: DurableObjectStub,
  node: { path: string; objectKey: string | null },
) {
  const url = new URL("https://internal/snapshot");
  if (node.objectKey) url.searchParams.set("objectKey", node.objectKey);
  const response = await room.fetch(new Request(url));
  if (!response.ok)
    throw new Error(`Could not read the live draft for ${node.path}`);
  return v.parse(draftSchema, await response.json());
}

async function setDraftBase(
  room: DurableObjectStub,
  path: string,
  base: string,
  text: string,
) {
  const response = await room.fetch(
    new Request("https://internal/checkpointed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base, text }),
    }),
  );
  if (response.status === 409) throw new DraftRevisionConflict(path);
  if (!response.ok)
    throw new Error(`Could not acknowledge the saved draft for ${path}`);
}

/**
 * Settles a draft that could not merge with a newer saved revision. Keeping the
 * draft makes it the next revision. Keeping the saved revision replaces it.
 */
export async function resolveDraftConflict(opts: {
  bindings: App.Locals["bindings"];
  db: Db;
  sources: S3Client;
  projectId: string;
  nodeId: string;
  keep: "draft" | "saved";
}) {
  const namespace = opts.bindings?.COLLABORATION;
  const node = (await listProjectNodes(opts.db, opts.projectId)).find(
    ({ id, kind }) => id === opts.nodeId && kind === "text",
  );
  if (!namespace || !node) throw new Error("File not found");
  const room = namespace.getByName(
    collaborationRoomName(opts.projectId, node.id),
  );
  const draft = await readDraft(room, node);
  const saved = await readNodeText(opts.sources, node.objectKey);
  await setDraftBase(
    room,
    node.path,
    draft.base,
    opts.keep === "draft" ? saved : draft.text,
  );
  if (opts.keep === "saved")
    await notifyCollaborationExternalWrite(
      opts.bindings,
      opts.projectId,
      node.id,
      saved,
    );
}

export async function notifyProjectReviewsChanged(
  bindings: App.Locals["bindings"],
  projectId: string,
) {
  await notifyProjectRoom(bindings, projectId, "reviews-changed");
}

export async function notifyProjectChanged(
  bindings: App.Locals["bindings"],
  projectId: string,
) {
  await notifyProjectRoom(bindings, projectId, "project-changed");
}

async function notifyProjectRoom(
  bindings: App.Locals["bindings"],
  projectId: string,
  path: "reviews-changed" | "project-changed",
) {
  const namespace = bindings?.COLLABORATION;
  if (!namespace) return;
  try {
    const stub = namespace.getByName(
      collaborationRoomName(projectId, "reviews"),
    );
    await stub.fetch(
      new Request(`https://internal/${path}`, { method: "POST" }),
    );
  } catch (err) {
    console.warn(`[collaboration] ${path} notification failed:`, err);
  }
}
