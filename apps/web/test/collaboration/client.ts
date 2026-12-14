import assert from "node:assert/strict";

import type { Miniflare } from "miniflare";
import * as Y from "yjs";

import {
  decodeMultiplexServerMessage,
  encodeMultiplexClientMessage,
  isProjectEvent,
  multiplexCollaborationProtocol,
  type MultiplexServerMessage,
  projectEventsRequest,
  protocolSearchParam,
} from "#/features/collaboration/protocol";

/** What a test sends about its one document; the client adds the document. */
export type DocumentMessage =
  | { type: "sync"; vector: Uint8Array }
  | { type: "update" | "awareness"; update: Uint8Array }
  | { type: "save"; id: string };

export type DocumentClient = Awaited<ReturnType<typeof connectDocument>>;

/** The project's shared socket URL, as the browser opens it. */
export function projectSocketUrl(origin: string, projectId: string) {
  const url = new URL(`/api/collaboration/${projectId}`, origin);
  url.searchParams.set(protocolSearchParam, multiplexCollaborationProtocol);
  return url.href;
}

/**
 * A tab with one document open on the project's shared socket: what the
 * suites used per-file sockets for. `listen` also asks for project events.
 */
export async function connectDocument({
  mf,
  origin,
  projectId,
  nodeId,
  headers,
  clientId = 123,
  listen = false,
  sync = true,
}: {
  mf: Miniflare;
  origin: string;
  projectId: string;
  nodeId: string;
  headers: Record<string, string>;
  clientId?: number;
  listen?: boolean;
  sync?: boolean;
}) {
  const response = await mf.dispatchFetch(projectSocketUrl(origin, projectId), {
    headers: { ...headers, Upgrade: "websocket" },
  });
  assert.equal(response.status, 101, "Project socket was refused");
  const socket = response.webSocket;
  assert(socket);
  const messages: MultiplexServerMessage[] = [];
  // Project events' text frames, and "pdf" for each pushed PDF.
  const events: string[] = [];
  const doc = new Y.Doc();
  let closeCode = 0;
  let removed = false;
  socket.addEventListener("close", (event) => {
    closeCode = event.code;
  });
  socket.addEventListener("message", (event) => {
    const { data } = event;
    if (data === "pong") return;
    if (isProjectEvent(data)) {
      events.push(typeof data === "string" ? data : "pdf");
      return;
    }
    const message = decodeMultiplexServerMessage(data);
    if ("nodeId" in message && message.nodeId && message.nodeId !== nodeId)
      return;
    if (message.type === "closed") {
      removed = true;
      return;
    }
    messages.push(message);
    if (message.type === "sync" || message.type === "update")
      Y.applyUpdate(doc, message.update);
  });
  socket.accept();
  // As the browser does when the socket opens.
  socket.send("ping");
  const send = (message: DocumentMessage) =>
    socket.send(
      encodeMultiplexClientMessage(
        message.type === "sync"
          ? { ...message, nodeId, clientId }
          : { ...message, nodeId },
      ),
    );
  if (listen) socket.send(projectEventsRequest);
  if (sync) {
    send({ type: "sync", vector: Y.encodeStateVector(doc) });
    await eventually(
      () =>
        closeCode !== 0 ||
        messages.some((m) => m.type === "sync" || m.type === "error"),
      "Socket did not synchronize",
    );
  }
  return {
    socket,
    doc,
    messages,
    events,
    send,
    /** Stops the document, as closing its tab does. */
    closeDocument: () => socket.send(JSON.stringify({ type: "close", nodeId })),
    close: () => socket.close(),
    /**
     * How the document ended: the socket's close code, or 1008 when the room
     * closed only this document, as it does when the file is deleted.
     */
    closeCode: () => closeCode || (removed ? 1008 : 0),
    socketCloseCode: () => closeCode,
  };
}

export async function eventually(
  check: () => Promise<boolean> | boolean,
  label: string,
  timeoutMs = 12_000,
) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    assert(Date.now() < deadline, label);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
