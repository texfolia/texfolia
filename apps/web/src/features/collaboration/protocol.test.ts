import { describe, expect, test } from "bun:test";

import { encodePdfFrame } from "~/features/compile/pdf-frame";

import {
  awarenessFrame,
  encodeCompileReply,
  fileRequest,
  maxCollaborationBytes,
  isProjectEvent,
  maxNameLength,
  readAwareness,
} from "./protocol";

describe("collaboration protocol", () => {
  test("project events are told apart from documents' messages", () => {
    for (const event of [
      JSON.stringify({ type: "build", snapshot: {} }),
      JSON.stringify({ type: "metadata", version: 1 }),
      encodePdfFrame({ key: "k", bytes: new Uint8Array([1]) }).slice().buffer,
    ])
      expect(isProjectEvent(event)).toBe(true);
    for (const message of [
      '__YPS:{"type":"people","people":[]}',
      new Uint8Array([0, 1, 2, 0, 0]).buffer,
      encodeCompileReply({ type: "compiled", id: crypto.randomUUID() }),
      "pong",
    ])
      expect(isProjectEvent(message)).toBe(false);
  });
});

test("file sockets accept only bounded Yjs frames and explicit saves", () => {
  const id = crypto.randomUUID();

  expect(fileRequest(`__YPS:${JSON.stringify({ type: "save", id })}`)).toEqual({
    type: "save",
    id,
  });
  expect(fileRequest(new Uint8Array([0, 1, 2, 0, 0]))).toMatchObject({
    type: "update",
    handshake: true,
  });

  for (const frame of [
    JSON.stringify({ type: "save", id }),
    `__YPS:${JSON.stringify({ type: "save", id, nodeId: id })}`,
    new Uint8Array([7]),
    new Uint8Array([0, 2, 5, 1]),
    new Uint8Array([0, 0, 1, 0, 1]),
    new Uint8Array([1, 129, 16, ...new Uint8Array(2049)]),
    new ArrayBuffer(maxCollaborationBytes + 9),
  ])
    expect(() => fileRequest(frame)).toThrow();
});

describe("stored awareness", () => {
  const frame = (state: unknown) => awarenessFrame(7, 1, state);
  const position = {
    type: { client: 0xffffffff, clock: Number.MAX_SAFE_INTEGER },
    tname: "source",
    item: { client: 0xffffffff, clock: Number.MAX_SAFE_INTEGER },
    assoc: -1,
  };

  test("keeps only the cursor, and attachments stay well under their limit", () => {
    const { clock, cursor } = readAwareness(
      frame({
        user: { name: "n".repeat(1000), color: "#000" },
        cursor: { anchor: { ...position, extra: "x" }, head: position },
        extra: "x".repeat(1000),
      }),
      7,
    );

    expect(clock).toBe(1);
    expect(JSON.parse(cursor ?? "")).toEqual({
      anchor: position,
      head: position,
    });

    // A socket's attachment: two-byte names and IDs. Cursors are kept apart.
    const name = "名".repeat(maxNameLength);
    const attachment = JSON.stringify({
      file: { nodeId: crypto.randomUUID(), clientId: 0xffffffff },
      projectId: crypto.randomUUID(),
      userId: `share:${crypto.randomUUID()}`,
      name: "",
    });

    expect(attachment.length + 2 * name.length).toBeLessThan(1024);
  });

  test("a cleared or absent cursor is stored without one", () => {
    expect(readAwareness(frame(null), 7).cursor).toBeNull();
    expect(readAwareness(frame({ cursor: null }), 7).cursor).toBe("null");
  });

  test("positions name only the document's root, and other clients are refused", () => {
    expect(() =>
      readAwareness(
        frame({ cursor: { anchor: { tname: "x".repeat(900) }, head: {} } }),
        7,
      ),
    ).toThrow();
    expect(() => readAwareness(frame(null), 8)).toThrow(/identity/);
  });
});
