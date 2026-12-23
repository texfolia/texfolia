import type { S3Client } from "@aws-sdk/client-s3";

import {
  applyExternalTextToYDoc,
  collaborationRoomName,
  parseCollaborationRoomName,
} from "#lib/server/collaboration/doc.ts";
import type { DbConnection } from "#lib/server/db/index.ts";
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
  db: DbConnection;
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
 * Persist the latest synchronized Yjs drafts as saved revisions so compile and
 * Git operate on the same source collaborators currently see.
 */
export async function checkpointProjectDrafts(opts: {
  bindings: App.Locals["bindings"];
  db: DbConnection;
  sources: S3Client;
  projectId: string;
}) {
  const namespace = opts.bindings?.COLLABORATION;
  if (!namespace) return;

  const nodes = await listProjectNodes(opts.db, opts.projectId);
  let changed = false;
  for (const node of nodes) {
    if (node.kind !== "text") continue;
    const stub = namespace.getByName(
      collaborationRoomName(opts.projectId, node.id),
    );
    const snapshotUrl = new URL("https://internal/snapshot");
    if (node.objectKey) {
      snapshotUrl.searchParams.set("objectKey", node.objectKey);
    }
    const response = await stub.fetch(new Request(snapshotUrl));
    if (!response.ok) {
      throw new Error(`Could not read the live draft for ${node.path}`);
    }
    const payload: { text?: unknown; base?: unknown } = await response.json();
    if (typeof payload.text !== "string" || typeof payload.base !== "string") {
      throw new Error(`Invalid live draft for ${node.path}`);
    }
    const saved = await readNodeText(opts.sources, node.objectKey);
    if (payload.text === saved && payload.base === saved) continue;
    if (payload.base !== saved && payload.text !== saved) {
      throw new DraftRevisionConflict(node.path);
    }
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
      changed = true;
    }
    const acknowledged = await stub.fetch(
      new Request("https://internal/checkpointed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
    if (acknowledged.status === 409) throw new DraftRevisionConflict(node.path);
    if (!acknowledged.ok) {
      throw new Error(`Could not acknowledge the saved draft for ${node.path}`);
    }
  }
  if (changed) await notifyProjectChanged(opts.bindings, opts.projectId);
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
