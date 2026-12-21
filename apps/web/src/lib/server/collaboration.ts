import { getServerByName } from "partyserver";

import {
  applyExternalTextToYDoc,
  collaborationRoomName,
  parseCollaborationRoomName,
} from "#lib/server/collaboration/doc.ts";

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
  platformEnv: App.Platform["env"] | undefined,
  projectId: string,
  nodeId: string,
  text: string,
): Promise<void> {
  const ns = platformEnv?.COLLABORATION;
  if (!ns) return;
  try {
    const room = collaborationRoomName(projectId, nodeId);
    const stub = await getServerByName(
      ns as unknown as Parameters<typeof getServerByName>[0],
      room,
    );
    await stub.fetch(
      new Request("https://internal/external-write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      }),
    );
  } catch (err) {
    console.warn("[collaboration] external write sync failed:", err);
  }
}
