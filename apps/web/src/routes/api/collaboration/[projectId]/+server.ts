import { error, json } from "@sveltejs/kit";
import { and, eq, isNull } from "drizzle-orm";

import {
  applyLocalUpdate,
  encodeLocalState,
  getOrCreateLocalRoom,
  touchPeer,
} from "#lib/server/collaboration.ts";
import { projectNode } from "#lib/server/db/schema.ts";
import {
  canWrite,
  readNodeText,
  resolveProjectAccess,
} from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function fromBase64(str: string): Uint8Array {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const GET: RequestHandler = async ({
  params,
  request,
  url,
  locals,
  platform,
  cookies,
}) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(401, "Unauthorized");

  const userId =
    locals.user?.id ??
    `guest:${cookies.get("texfolia_share")?.slice(0, 8) ?? "anon"}`;
  const userName = locals.user?.name ?? "Guest";

  // Production / Cloudflare Worker path: forward WebSocket directly to the existing ProjectCollaboration DO.
  if (
    request.headers.get("Upgrade")?.toLowerCase() === "websocket" &&
    platform?.env?.COLLABORATION
  ) {
    const nodeId = url.searchParams.get("nodeId");
    const clientId = Number(url.searchParams.get("clientId"));
    const headers = new Headers({ Upgrade: "websocket" });
    headers.set(
      "X-Collaboration-Session",
      JSON.stringify({
        ...(nodeId ? { file: { nodeId, clientId } } : {}),
        projectId: params.projectId,
        userId,
        name: userName.slice(0, 64),
      }),
    );
    return platform.env.COLLABORATION.getByName(params.projectId).fetch(
      new Request(request.url, { headers }),
    );
  }

  // Local dev / SSE real-time collaboration path for two-session editing.
  const nodeId = url.searchParams.get("nodeId");
  if (!nodeId) throw error(400, "Missing nodeId");
  const clientId = url.searchParams.get("clientId") || crypto.randomUUID();
  const color = url.searchParams.get("color") || "#2563eb";

  const [node] = await locals.db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.id, nodeId),
        eq(projectNode.projectId, params.projectId),
        isNull(projectNode.deletedAt),
      ),
    )
    .limit(1);
  if (!node) throw error(404, "File not found");

  const initialText = await readNodeText(locals.sources, node.objectKey);
  const room = getOrCreateLocalRoom(params.projectId, nodeId, initialText);
  const peers = touchPeer(params.projectId, nodeId, clientId, {
    userId,
    name: userName,
    color,
  });

  if (request.headers.get("accept")?.includes("text/event-stream")) {
    let cleanup: (() => void) | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const enc = new TextEncoder();
        const send = (event: string, data: unknown) => {
          controller.enqueue(
            enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        };
        const initial = encodeLocalState(params.projectId, nodeId, initialText);
        send("sync", { update: toBase64(initial), peers });

        const listener = (update: Uint8Array) => {
          try {
            const activePeers = touchPeer(params.projectId, nodeId, clientId, {
              userId,
              name: userName,
              color,
            });
            send("update", { update: toBase64(update), peers: activePeers });
          } catch {
            cleanup?.();
          }
        };
        room.listeners.add(listener);
        const heartbeat = setInterval(() => {
          try {
            controller.enqueue(enc.encode(": keepalive\n\n"));
          } catch {
            cleanup?.();
          }
        }, 15_000);
        cleanup = () => {
          room.listeners.delete(listener);
          clearInterval(heartbeat);
        };
      },
      cancel() {
        cleanup?.();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  const state = encodeLocalState(params.projectId, nodeId, initialText);
  return json({ update: toBase64(state), peers });
};

export const POST: RequestHandler = async ({
  params,
  request,
  locals,
  cookies,
}) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access || !canWrite(access.role))
    throw error(403, "Write access required");

  const body = (await request.json()) as {
    nodeId: string;
    clientId: string;
    color?: string;
    update: string;
  };
  if (!body.nodeId || !body.update)
    throw error(400, "Missing nodeId or update");

  const updateBytes = fromBase64(body.update);
  applyLocalUpdate(params.projectId, body.nodeId, updateBytes);
  const peers = touchPeer(
    params.projectId,
    body.nodeId,
    body.clientId || "unknown",
    {
      userId: locals.user?.id ?? "guest",
      name: locals.user?.name ?? "Guest",
      color: body.color || "#2563eb",
    },
  );

  return json({ ok: true, peers });
};
