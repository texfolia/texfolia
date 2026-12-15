import assert from "node:assert/strict";

import type { Miniflare } from "miniflare";
import * as Y from "yjs";

import { projectEventsRequest } from "~/features/collaboration/protocol";

import {
  type DocumentMessage,
  type DocumentReply,
  encodeRequest,
  replyReader,
} from "./frames";

export type { DocumentMessage } from "./frames";

export type DocumentClient = Awaited<ReturnType<typeof connectDocument>>;

export function projectSocketUrl(
  origin: string,
  projectId: string,
  nodeId?: string,
  clientId = 123,
) {
  const url = new URL(`/api/collaboration/${projectId}`, origin);
  if (nodeId) {
    url.searchParams.set("nodeId", nodeId);
    url.searchParams.set("clientId", String(clientId));
  }
  return url.href;
}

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
  const response = await mf.dispatchFetch(
    projectSocketUrl(origin, projectId, nodeId, clientId),
    {
      headers: { ...headers, Upgrade: "websocket" },
    },
  );
  assert.equal(response.status, 101, "Project socket was refused");
  const socket = response.webSocket;
  assert(socket);
  const messages: DocumentReply[] = [];
  // Project events' text frames, and "pdf" for each pushed PDF.
  const events: string[] = [];
  const doc = new Y.Doc();
  let closeCode = 0;
  const read = replyReader();
  socket.addEventListener("close", (event) => {
    closeCode = event.code;
  });
  socket.addEventListener("message", (event) => {
    const message = read(event.data);
    if (!message) return;
    messages.push(message);
    if (message.type === "sync" || message.type === "update")
      Y.applyUpdate(doc, message.update, "server");
  });
  socket.accept();
  const send = (message: DocumentMessage) =>
    socket.send(encodeRequest(message));
  const project = listen
    ? (
        await mf.dispatchFetch(projectSocketUrl(origin, projectId), {
          headers: { ...headers, Upgrade: "websocket" },
        })
      ).webSocket
    : null;
  let eventCloseCode = 0;
  if (project) {
    project.addEventListener("close", (event) => {
      eventCloseCode = event.code;
    });
    project.addEventListener("message", (event) =>
      events.push(typeof event.data === "string" ? event.data : "pdf"),
    );
    project.accept();
    project.send(projectEventsRequest);
  }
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
    close: () => {
      if (socket.readyState === 1) socket.close();
      if (project?.readyState === 1) project.close();
    },
    closeCode: () => closeCode,
    eventCloseCode: () => eventCloseCode,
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
