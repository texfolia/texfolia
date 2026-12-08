import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as v from "valibot";

/**
 * The document ID of a project's scratchpad: shared Markdown notes that are not
 * a file. Every other document is a text file, identified by its node.
 */
export const scratchpadId = "scratchpad";
export const documentIdSchema = v.union([
  v.pipe(v.string(), v.uuid()),
  v.literal(scratchpadId),
]);

export const maxCollaborationBytes = 20 * 1024 * 1024;
// A client's frame repeats its user, which the room ignores. What the room keeps is
// smaller: see `maxCursorLength`.
const maxAwarenessBytes = 2048;
/** Names are stored with each socket, whose storage is limited. */
export const maxNameLength = 100;
/**
 * The stored cursor's JSON. With the name and IDs, a socket's stored data stays
 * under 1 KiB of the 2 KiB that Durable Objects allow.
 */
const maxCursorLength = 512;
const maxControlLength = 1024;

/**
 * Multiplexed project sockets carry every open file over one WebSocket.
 */
export const multiplexCollaborationProtocol = "3";
export const protocolSearchParam = "protocol";

// Yjs traffic travels as binary frames whose first byte is the message type,
// as y-websocket does. Control messages (`save`, `saved`, `error`, `people`)
// stay JSON.
const frameType = { sync: 0, update: 1, awareness: 2 } as const;

const syncMetaSchema = v.object({
  dirty: v.boolean(),
  objectKey: v.nullable(v.string()),
  canWrite: v.boolean(),
  user: v.object({ name: v.string(), color: v.string() }),
});
const clientControlSchema = v.strictObject({
  type: v.literal("save"),
  id: v.pipe(v.string(), v.uuid()),
});
const multiplexNodeIdSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(64),
);
const multiplexClientControlSchema = v.variant("type", [
  v.strictObject({
    type: v.literal("save"),
    nodeId: multiplexNodeIdSchema,
    id: v.pipe(v.string(), v.uuid()),
  }),
  v.strictObject({
    type: v.literal("close"),
    nodeId: multiplexNodeIdSchema,
  }),
]);
const serverControlSchema = v.variant("type", [
  v.object({
    type: v.literal("saved"),
    id: v.pipe(v.string(), v.uuid()),
    value: v.string(),
    // Null for the scratchpad, which is saved in the room.
    objectKey: v.nullable(v.string()),
    updatedAt: v.number(),
  }),
  v.object({
    type: v.literal("error"),
    message: v.string(),
    id: v.optional(v.pipe(v.string(), v.uuid())),
  }),
  v.object({
    type: v.literal("people"),
    people: v.array(
      v.object({
        name: v.string(),
        color: v.string(),
        nodeId: v.optional(documentIdSchema),
      }),
    ),
  }),
]);
const multiplexServerControlSchema = v.variant("type", [
  v.object({
    type: v.literal("saved"),
    nodeId: multiplexNodeIdSchema,
    id: v.pipe(v.string(), v.uuid()),
    value: v.string(),
    objectKey: v.nullable(v.string()),
    updatedAt: v.number(),
  }),
  v.object({
    type: v.literal("error"),
    nodeId: v.optional(multiplexNodeIdSchema),
    message: v.string(),
    id: v.optional(v.pipe(v.string(), v.uuid())),
  }),
  v.object({
    type: v.literal("closed"),
    nodeId: multiplexNodeIdSchema,
    reason: v.string(),
  }),
  v.object({
    type: v.literal("people"),
    people: v.array(
      v.object({
        name: v.string(),
        color: v.string(),
        nodeId: v.optional(multiplexNodeIdSchema),
      }),
    ),
  }),
]);
export type Person = { name: string; color: string; nodeId?: string };

// Project-wide requests on a multiplexed socket, answered by ID. They travel
// beside the documents' messages, which each name a document.
const uuidSchema = v.pipe(v.string(), v.uuid());
/**
 * Saves every unsaved document, then builds the saved project. Edits sent
 * before it are in the build.
 */
const compileMessageSchema = v.strictObject({
  type: v.literal("compile"),
  id: uuidSchema,
  mainFile: v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
  clean: v.boolean(),
  fast: v.boolean(),
  auto: v.boolean(),
  editor: v.optional(
    v.strictObject({
      editorId: uuidSchema,
      sequence: v.pipe(
        v.number(),
        v.integer(),
        v.minValue(0),
        v.maxValue(Number.MAX_SAFE_INTEGER),
      ),
    }),
  ),
  // The tab's metadata version with live text.
  structure: v.optional(v.pipe(v.string(), v.maxLength(128))),
});
export type CompileMessage = v.InferOutput<typeof compileMessageSchema>;
const compileReplySchema = v.variant("type", [
  v.object({
    type: v.literal("compiled"),
    id: uuidSchema,
    // Absent when whether the build was accepted is unknown.
    revision: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  }),
  v.object({
    type: v.literal("compile-failed"),
    id: uuidSchema,
    status: v.pipe(v.number(), v.integer()),
    error: v.string(),
    retryAfter: v.optional(v.number()),
    // The file that could not be saved.
    fileId: v.optional(multiplexNodeIdSchema),
  }),
]);
export type CompileReply = v.InferOutput<typeof compileReplySchema>;

/** A compile request, or null for a document's message. */
export function decodeCompileMessage(data: unknown): CompileMessage | null {
  if (typeof data !== "string" || !data.startsWith('{"type":"compile"'))
    return null;
  if (data.length > maxControlLength)
    throw new Error("Invalid collaboration message");
  return v.parse(compileMessageSchema, JSON.parse(data));
}

/** A compile request's answer, or null for a document's message. */
export function decodeCompileReply(data: unknown): CompileReply | null {
  if (typeof data !== "string" || !data.startsWith('{"type":"compile'))
    return null;
  return v.parse(compileReplySchema, JSON.parse(data));
}

// Both start with their type, which the decoders above look for.
export function encodeCompileMessage({ type, ...rest }: CompileMessage) {
  return JSON.stringify({ type, ...rest });
}
export function encodeCompileReply({ type, ...rest }: CompileReply) {
  return JSON.stringify({ type, ...rest });
}

export type ClientMessage =
  | { type: "sync"; vector: Uint8Array }
  | { type: "update"; update: Uint8Array }
  | { type: "awareness"; update: Uint8Array }
  // While synchronized every update has already been sent on the ordered
  // socket, so a save carries no payload.
  | v.InferOutput<typeof clientControlSchema>;
export type ServerMessage =
  | ({ type: "sync"; update: Uint8Array; vector: Uint8Array } & v.InferOutput<
      typeof syncMetaSchema
    >)
  | { type: "update"; update: Uint8Array }
  | { type: "awareness"; update: Uint8Array }
  | v.InferOutput<typeof serverControlSchema>;

export type MultiplexClientMessage =
  | { type: "sync"; nodeId: string; clientId: number; vector: Uint8Array }
  | { type: "update"; nodeId: string; update: Uint8Array }
  | { type: "awareness"; nodeId: string; update: Uint8Array }
  | v.InferOutput<typeof multiplexClientControlSchema>;
export type MultiplexServerMessage =
  | ({
      type: "sync";
      nodeId: string;
      update: Uint8Array;
      vector: Uint8Array;
    } & v.InferOutput<typeof syncMetaSchema>)
  | { type: "update"; nodeId: string; update: Uint8Array }
  | { type: "awareness"; nodeId: string; update: Uint8Array }
  | v.InferOutput<typeof multiplexServerControlSchema>;

function asBytes(data: ArrayBuffer | ArrayBufferView) {
  return data instanceof ArrayBuffer
    ? new Uint8Array(data)
    : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function frame(type: number, payload: Uint8Array) {
  const bytes = new Uint8Array(payload.byteLength + 1);
  bytes[0] = type;
  bytes.set(payload, 1);
  return bytes;
}

export function encodeClientMessage(message: ClientMessage) {
  switch (message.type) {
    case "sync":
      return frame(frameType.sync, message.vector);
    case "update":
    case "awareness":
      return frame(frameType[message.type], message.update);
    case "save":
      return JSON.stringify(message);
  }
}

export function decodeClientMessage(
  data: string | ArrayBuffer | ArrayBufferView,
): ClientMessage {
  if (typeof data === "string") {
    if (data.length > maxControlLength)
      throw new Error("Invalid collaboration message");
    return v.parse(clientControlSchema, JSON.parse(data));
  }
  if (data.byteLength < 1 || data.byteLength > maxCollaborationBytes + 1)
    throw new Error("Invalid collaboration message");
  const bytes = asBytes(data);
  const payload = bytes.subarray(1);
  switch (bytes[0]) {
    case frameType.sync:
      return { type: "sync", vector: payload };
    case frameType.update:
      return { type: "update", update: payload };
    case frameType.awareness:
      if (payload.byteLength > maxAwarenessBytes)
        throw new Error("Invalid collaboration message");
      return { type: "awareness", update: payload };
    default:
      throw new Error("Invalid collaboration message");
  }
}

export function encodeServerMessage(message: ServerMessage) {
  switch (message.type) {
    case "sync": {
      const { update, vector, dirty, objectKey, canWrite, user } = message;
      const encoder = encoding.createEncoder();
      encoding.writeUint8(encoder, frameType.sync);
      encoding.writeVarUint8Array(encoder, update);
      encoding.writeVarUint8Array(encoder, vector);
      encoding.writeVarString(
        encoder,
        JSON.stringify({ dirty, objectKey, canWrite, user }),
      );
      return encoding.toUint8Array(encoder);
    }
    case "update":
    case "awareness":
      return frame(frameType[message.type], message.update);
    default:
      return JSON.stringify(message);
  }
}

export function decodeServerMessage(data: unknown): ServerMessage {
  if (typeof data === "string")
    return v.parse(serverControlSchema, JSON.parse(data));
  if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data))
    throw new Error("Invalid collaboration response");
  const bytes = asBytes(data);
  if (bytes.byteLength < 1) throw new Error("Invalid collaboration response");
  switch (bytes[0]) {
    case frameType.sync: {
      const decoder = decoding.createDecoder(bytes.subarray(1));
      const update = decoding.readVarUint8Array(decoder);
      const vector = decoding.readVarUint8Array(decoder);
      const meta = v.parse(
        syncMetaSchema,
        JSON.parse(decoding.readVarString(decoder)),
      );
      return { type: "sync", update, vector, ...meta };
    }
    case frameType.update:
      return { type: "update", update: bytes.subarray(1) };
    case frameType.awareness:
      return { type: "awareness", update: bytes.subarray(1) };
    default:
      throw new Error("Invalid collaboration response");
  }
}

export function encodeMultiplexClientMessage(message: MultiplexClientMessage) {
  switch (message.type) {
    case "sync": {
      const encoder = encoding.createEncoder();
      encoding.writeUint8(encoder, frameType.sync);
      encoding.writeVarString(encoder, message.nodeId);
      encoding.writeVarUint(encoder, message.clientId);
      encoding.writeUint8Array(encoder, message.vector);
      return encoding.toUint8Array(encoder);
    }
    case "update":
    case "awareness": {
      const encoder = encoding.createEncoder();
      encoding.writeUint8(encoder, frameType[message.type]);
      encoding.writeVarString(encoder, message.nodeId);
      encoding.writeUint8Array(encoder, message.update);
      return encoding.toUint8Array(encoder);
    }
    case "save":
    case "close":
      return JSON.stringify(message);
  }
}

/**
 * Decodes a client's frame. A room that knows which IDs it holds passes their
 * schema, which then checks each frame's node ID once.
 */
export function decodeMultiplexClientMessage(
  data: string | ArrayBuffer | ArrayBufferView,
  nodeIdSchema: v.GenericSchema<string, string> = multiplexNodeIdSchema,
): MultiplexClientMessage {
  if (typeof data === "string") {
    if (data.length > maxControlLength)
      throw new Error("Invalid collaboration message");
    const message = v.parse(multiplexClientControlSchema, JSON.parse(data));
    if (nodeIdSchema !== multiplexNodeIdSchema)
      v.parse(nodeIdSchema, message.nodeId);
    return message;
  }
  if (data.byteLength < 1 || data.byteLength > maxCollaborationBytes + 64)
    throw new Error("Invalid collaboration message");
  const bytes = asBytes(data);
  const decoder = decoding.createDecoder(bytes.subarray(1));
  const nodeId = v.parse(nodeIdSchema, decoding.readVarString(decoder));
  switch (bytes[0]) {
    case frameType.sync: {
      const clientId = v.parse(
        v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(0xffffffff)),
        decoding.readVarUint(decoder),
      );
      const vector = bytes.subarray(1 + decoder.pos);
      return { type: "sync", nodeId, clientId, vector };
    }
    case frameType.update: {
      const update = bytes.subarray(1 + decoder.pos);
      if (update.byteLength > maxCollaborationBytes)
        throw new Error("Invalid collaboration message");
      return { type: "update", nodeId, update };
    }
    case frameType.awareness: {
      const update = bytes.subarray(1 + decoder.pos);
      if (update.byteLength > maxAwarenessBytes)
        throw new Error("Invalid collaboration message");
      return { type: "awareness", nodeId, update };
    }
    default:
      throw new Error("Invalid collaboration message");
  }
}

export function encodeMultiplexServerMessage(message: MultiplexServerMessage) {
  switch (message.type) {
    case "sync": {
      const { nodeId, update, vector, dirty, objectKey, canWrite, user } =
        message;
      const encoder = encoding.createEncoder();
      encoding.writeUint8(encoder, frameType.sync);
      encoding.writeVarString(encoder, nodeId);
      encoding.writeVarUint8Array(encoder, update);
      encoding.writeVarUint8Array(encoder, vector);
      encoding.writeVarString(
        encoder,
        JSON.stringify({ dirty, objectKey, canWrite, user }),
      );
      return encoding.toUint8Array(encoder);
    }
    case "update":
    case "awareness": {
      const encoder = encoding.createEncoder();
      encoding.writeUint8(encoder, frameType[message.type]);
      encoding.writeVarString(encoder, message.nodeId);
      encoding.writeUint8Array(encoder, message.update);
      return encoding.toUint8Array(encoder);
    }
    default:
      return JSON.stringify(message);
  }
}

export function decodeMultiplexServerMessage(
  data: unknown,
): MultiplexServerMessage {
  if (typeof data === "string")
    return v.parse(multiplexServerControlSchema, JSON.parse(data));
  if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data))
    throw new Error("Invalid collaboration response");
  const bytes = asBytes(data);
  if (bytes.byteLength < 1) throw new Error("Invalid collaboration response");
  const decoder = decoding.createDecoder(bytes.subarray(1));
  const nodeId = v.parse(
    multiplexNodeIdSchema,
    decoding.readVarString(decoder),
  );
  switch (bytes[0]) {
    case frameType.sync: {
      const update = decoding.readVarUint8Array(decoder);
      const vector = decoding.readVarUint8Array(decoder);
      const meta = v.parse(
        syncMetaSchema,
        JSON.parse(decoding.readVarString(decoder)),
      );
      return { type: "sync", nodeId, update, vector, ...meta };
    }
    case frameType.update:
      return {
        type: "update",
        nodeId,
        update: bytes.subarray(1 + decoder.pos),
      };
    case frameType.awareness:
      return {
        type: "awareness",
        nodeId,
        update: bytes.subarray(1 + decoder.pos),
      };
    default:
      throw new Error("Invalid collaboration response");
  }
}
const positionId = v.object({
  client: v.pipe(v.number(), v.integer(), v.minValue(0)),
  clock: v.pipe(v.number(), v.integer(), v.minValue(0)),
});
const relativePosition = v.object({
  type: v.optional(v.nullable(positionId)),
  // Every document has one root type.
  tname: v.optional(v.nullable(v.literal("source"))),
  item: v.optional(v.nullable(positionId)),
  assoc: v.optional(v.pipe(v.number(), v.integer())),
});
const awarenessState = v.object({
  cursor: v.optional(
    v.nullable(v.object({ anchor: relativePosition, head: relativePosition })),
  ),
});

export function awarenessFrame(
  clientId: number,
  clock: number,
  state: unknown,
) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 1);
  encoding.writeVarUint(encoder, clientId);
  encoding.writeVarUint(encoder, clock);
  encoding.writeVarString(encoder, JSON.stringify(state));
  return encoding.toUint8Array(encoder);
}

// A client's awareness state without the user, which the room adds: `cursor` as
// JSON for socket attachments, and `state` parsed for frames built in memory.
// Both are null when the tab shows no cursor state.
export function readAwareness(bytes: Uint8Array, clientId: number) {
  const decoder = decoding.createDecoder(bytes);
  if (
    decoding.readVarUint(decoder) !== 1 ||
    decoding.readVarUint(decoder) !== clientId
  )
    throw new Error("Invalid awareness identity");
  const clock = decoding.readVarUint(decoder);
  const raw: unknown = JSON.parse(decoding.readVarString(decoder));
  const state =
    raw === null
      ? null
      : { cursor: v.parse(awarenessState, raw).cursor ?? null };
  const cursor = state && JSON.stringify(state.cursor);
  if (cursor !== null && cursor.length > maxCursorLength)
    throw new Error("Invalid collaboration message");
  return { clock, cursor, state };
}
