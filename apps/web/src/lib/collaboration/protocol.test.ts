import { describe, expect, test } from "bun:test";

import { encodePdfFrame } from "#/lib/compile/pdf-frame";

import {
  awarenessFrame,
  decodeMultiplexClientMessage,
  decodeMultiplexServerMessage,
  documentIdSchema,
  encodeCompileReply,
  encodeMultiplexClientMessage,
  encodeMultiplexServerMessage,
  isProjectEvent,
  maxCollaborationBytes,
  maxNameLength,
  multiplexCollaborationProtocol,
  type MultiplexClientMessage,
  type MultiplexServerMessage,
  readAwareness,
} from "./protocol";

const bytes = (...values: number[]) => new Uint8Array(values);
const buffer = (frame: string | Uint8Array) => {
  if (typeof frame === "string") return frame;
  return frame.slice().buffer;
};

describe("collaboration protocol", () => {
  test("old base64 JSON Yjs messages are rejected", () => {
    const nodeId = crypto.randomUUID();
    for (const message of [
      { type: "sync", nodeId, vector: "AA==" },
      { type: "update", nodeId, update: "AA==" },
      { type: "awareness", nodeId, update: "AA==" },
      { type: "save", nodeId, id: crypto.randomUUID(), update: "AA==" },
    ])
      expect(() =>
        decodeMultiplexClientMessage(JSON.stringify(message)),
      ).toThrow();
  });

  test("malformed and oversized frames are rejected", () => {
    const nodeId = crypto.randomUUID();

    expect(() => decodeMultiplexClientMessage(bytes(7, 1).buffer)).toThrow();
    expect(() =>
      decodeMultiplexClientMessage(
        new ArrayBuffer(maxCollaborationBytes + 100),
      ),
    ).toThrow();
    expect(() =>
      decodeMultiplexClientMessage(
        buffer(
          encodeMultiplexClientMessage({
            type: "awareness",
            nodeId,
            update: new Uint8Array(2049),
          }),
        ),
      ),
    ).toThrow();
  });

  test("project events are told apart from documents' messages", () => {
    for (const event of [
      JSON.stringify({ type: "build", snapshot: {} }),
      JSON.stringify({ type: "metadata", version: 1 }),
      JSON.stringify({ type: "comment", threadId: "t" }),
      encodePdfFrame({ key: "k", bytes: bytes(1) }).slice().buffer,
    ])
      expect(isProjectEvent(event)).toBe(true);
    const nodeId = crypto.randomUUID();
    for (const message of [
      encodeMultiplexServerMessage({ type: "error", message: "nope" }),
      encodeMultiplexServerMessage({ type: "people", people: [] }),
      encodeMultiplexServerMessage({
        type: "update",
        nodeId,
        update: bytes(1),
      }),
      encodeCompileReply({ type: "compiled", id: crypto.randomUUID() }),
      "pong",
    ])
      expect(isProjectEvent(buffer(message))).toBe(false);

    // A tab that has never heard of them would read events as errors.
    expect(Number(multiplexCollaborationProtocol)).toBeGreaterThanOrEqual(4);
  });

  test("multiplex client messages round-trip with nodeId framing", () => {
    const nodeId = crypto.randomUUID();
    const update = bytes(1, 2, 3);
    for (const message of [
      { type: "sync", nodeId, clientId: 42, vector: update },
      { type: "sync", nodeId: "scratchpad", clientId: 7, vector: bytes(0) },
      { type: "update", nodeId, update },
      { type: "awareness", nodeId, update },
      { type: "save", nodeId, id: crypto.randomUUID() },
      { type: "close", nodeId },
    ] satisfies MultiplexClientMessage[]) {
      const frame = encodeMultiplexClientMessage(message);

      expect(decodeMultiplexClientMessage(buffer(frame))).toEqual(message);
    }

    expect(() => decodeMultiplexClientMessage(new ArrayBuffer(0))).toThrow();
    expect(() => decodeMultiplexClientMessage("x".repeat(2000))).toThrow();
  });

  test("multiplex server messages round-trip with nodeId framing", () => {
    const nodeId = crypto.randomUUID();
    const awareness = awarenessFrame(3, 1, null);
    for (const message of [
      {
        type: "sync",
        nodeId,
        update: bytes(4, 5, 6),
        vector: bytes(0),
        dirty: true,
        objectKey: null,
        canWrite: true,
        user: { name: "Ada", color: "#123456" },
      },
      { type: "update", nodeId, update: bytes(1, 2) },
      { type: "awareness", nodeId, update: awareness },
      {
        type: "saved",
        nodeId,
        id: crypto.randomUUID(),
        value: "text",
        objectKey: "key",
        updatedAt: 1,
      },
      { type: "error", nodeId, message: "nope" },
      { type: "error", message: "project error" },
      { type: "closed", nodeId, reason: "File removed" },
      {
        type: "people",
        people: [{ name: "Ada", color: "#123456", nodeId }],
      },
    ] satisfies MultiplexServerMessage[]) {
      const frame = encodeMultiplexServerMessage(message);

      expect(decodeMultiplexServerMessage(buffer(frame))).toEqual(message);
    }

    expect(() => decodeMultiplexServerMessage(new Blob())).toThrow();
    expect(() => decodeMultiplexServerMessage(bytes(9).buffer)).toThrow();
  });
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
      sessionId: crypto.randomUUID(),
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

test("a room's own node ID schema checks each frame's node ID", () => {
  const nodeId = crypto.randomUUID();
  const update = encodeMultiplexClientMessage({
    type: "update",
    nodeId,
    update: new Uint8Array([1, 2]),
  });
  const save = encodeMultiplexClientMessage({
    type: "save",
    nodeId: "settings",
    id: crypto.randomUUID(),
  });

  expect(decodeMultiplexClientMessage(update, documentIdSchema)).toMatchObject({
    type: "update",
    nodeId,
  });
  expect(decodeMultiplexClientMessage(save).nodeId).toBe("settings");
  expect(() => decodeMultiplexClientMessage(save, documentIdSchema)).toThrow();
  expect(() =>
    decodeMultiplexClientMessage(
      encodeMultiplexClientMessage({
        type: "awareness",
        nodeId: "not-a-document",
        update: new Uint8Array([0]),
      }),
      documentIdSchema,
    ),
  ).toThrow();
});
