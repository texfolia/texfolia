import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import type { WSMessage } from "partyserver";
import * as v from "valibot";
import {
  messageYjsSyncStep1,
  messageYjsSyncStep2,
  messageYjsUpdate,
} from "y-protocols/sync";

/** Every collaborative document is a text file, identified by its node UUID. */
export const documentIdSchema = v.pipe(v.string(), v.uuid());

export const maxCollaborationBytes = 20 * 1024 * 1024;
// A client's frame repeats its user, which the room ignores. What the room keeps is
// smaller: see `maxCursorLength`.
const maxAwarenessBytes = 2048;
/** Names are stored with each socket, whose storage is limited. */
export const maxNameLength = 100;
/**
 * The stored cursor's JSON, kept small: the room holds one for every open
 * document of every tab.
 */
const maxCursorLength = 512;
const maxControlLength = 1024;

/** The first byte of a pushed PDF, the one binary project event. */
export const pdfFrameType = 3;

const sync = 0;
const awareness = 1;
const saveRequest = v.strictObject({
  type: v.literal("save"),
  id: v.pipe(v.string(), v.uuid()),
});

// Inspect standard Yjs frames before handing them to YServer. Only edits
// need the project's quota and journal, and cursors carry server identity.
export function fileRequest(message: WSMessage) {
  if (typeof message === "string") {
    if (!message.startsWith("__YPS:") || message.length > 1024)
      throw new Error("Invalid file request");
    return v.parse(saveRequest, JSON.parse(message.slice(6)));
  }
  const bytes =
    message instanceof ArrayBuffer
      ? new Uint8Array(message)
      : new Uint8Array(message.buffer, message.byteOffset, message.byteLength);
  if (bytes.length > maxCollaborationBytes + 8)
    throw new Error("File message too large");
  const decoder = decoding.createDecoder(bytes);
  const type = decoding.readVarUint(decoder);
  if (type === awareness) {
    const update = decoding.readVarUint8Array(decoder);
    if (update.length <= maxAwarenessBytes && !decoding.hasContent(decoder))
      return { type: "awareness" as const, update };
  }
  if (type === sync) {
    const step = decoding.readVarUint(decoder);
    const update = decoding.readVarUint8Array(decoder);
    if (
      update.length <= maxCollaborationBytes &&
      !decoding.hasContent(decoder)
    ) {
      if (step === messageYjsSyncStep1) return { type: "sync" as const, bytes };
      if (step === messageYjsSyncStep2 || step === messageYjsUpdate)
        return {
          type: "update" as const,
          update,
          handshake: step === messageYjsSyncStep2,
        };
    }
  }
  throw new Error("Invalid file request");
}

export const fileMessageSchema = v.variant("type", [
  v.object({
    type: v.literal("access"),
    dirty: v.boolean(),
    objectKey: v.nullable(v.string()),
    canWrite: v.boolean(),
    user: v.object({ name: v.string(), color: v.string() }),
  }),
  v.object({
    type: v.literal("saved"),
    id: v.pipe(v.string(), v.uuid()),
    value: v.string(),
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
        nodeId: v.optional(v.string()),
      }),
    ),
  }),
]);
export type FileMessage = v.InferOutput<typeof fileMessageSchema>;
export type Person = { name: string; color: string; nodeId?: string };

// Compile requests and replies share the project event stream.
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
    fileId: v.optional(documentIdSchema),
  }),
]);
export type CompileReply = v.InferOutput<typeof compileReplySchema>;

/** A compile request, or null for other messages. */
export function decodeCompileMessage(data: unknown): CompileMessage | null {
  if (typeof data !== "string" || !data.startsWith('{"type":"compile"'))
    return null;
  if (data.length > maxControlLength)
    throw new Error("Invalid collaboration message");
  return v.parse(compileMessageSchema, JSON.parse(data));
}

/** A compile request's answer, or null for other messages. */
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

// Project events: build snapshots, pushed PDFs, review updates, and changes to
// the project's files. The project's builds send them through the room, which
// sends them to every tab that may read the project. `ProjectBuildEvents`
// parses them.
const projectEventPrefixes = [
  '{"type":"build"',
  '{"type":"metadata"',
  '{"type":"review"',
];

export function encodeReviewEvent(nodeId?: string) {
  return JSON.stringify(
    nodeId ? { type: "review", nodeId } : { type: "review" },
  );
}

/**
 * Asks the room for the current build and file versions, which a tab needs
 * whenever it starts listening.
 */
export const projectEventsRequest = '{"type":"events"}';

/** Whether a server frame is a project event rather than a document's. */
export function isProjectEvent(data: unknown): data is string | ArrayBuffer {
  if (typeof data === "string")
    return projectEventPrefixes.some((prefix) => data.startsWith(prefix));
  return (
    data instanceof ArrayBuffer &&
    data.byteLength > 0 &&
    new Uint8Array(data, 0, 1)[0] === pdfFrameType
  );
}

/** A project event, and who receives it: by default every reader. */
export type ProjectEventDelivery = {
  frame: string | Uint8Array;
  // Only these users' tabs.
  userIds?: readonly string[];
  // Only signed-in people, not share-link guests.
  signedIn?: boolean;
};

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

// Discard the untrusted user identity before broadcasting a cursor.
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
