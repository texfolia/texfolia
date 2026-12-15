import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as v from "valibot";
import {
  messageYjsSyncStep1,
  messageYjsSyncStep2,
  messageYjsUpdate,
  writeUpdate,
} from "y-protocols/sync";

import {
  fileMessageSchema,
  type FileMessage,
} from "~/features/collaboration/protocol";

export type DocumentMessage =
  | { type: "sync"; vector: Uint8Array }
  | { type: "update" | "awareness"; update: Uint8Array }
  | { type: "save"; id: string };

export function encodeRequest(message: DocumentMessage) {
  if (message.type === "save") return `__YPS:${JSON.stringify(message)}`;
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, message.type === "awareness" ? 1 : 0);
  if (message.type === "sync") {
    encoding.writeVarUint(encoder, messageYjsSyncStep1);
    encoding.writeVarUint8Array(encoder, message.vector);
  } else if (message.type === "update") writeUpdate(encoder, message.update);
  else encoding.writeVarUint8Array(encoder, message.update);
  return encoding.toUint8Array(encoder);
}

type Access = Extract<FileMessage, { type: "access" }>;
export type DocumentReply =
  | Exclude<FileMessage, Access>
  | { type: "update" | "awareness"; update: Uint8Array }
  | (Omit<Access, "type"> & { type: "sync"; update: Uint8Array });

export function replyReader() {
  let access: Access | undefined;
  return (raw: unknown): DocumentReply | undefined => {
    if (typeof raw === "string") {
      if (!raw.startsWith("__YPS:")) return;
      const message = v.parse(fileMessageSchema, JSON.parse(raw.slice(6)));
      if (message.type !== "access") return message;
      access = message;
      return;
    }
    if (!(raw instanceof ArrayBuffer))
      throw new Error("Expected binary Yjs message");
    const decoder = decoding.createDecoder(new Uint8Array(raw));
    if (decoding.readVarUint(decoder) === 1)
      return { type: "awareness", update: decoding.readVarUint8Array(decoder) };
    const step = decoding.readVarUint(decoder);
    if (step === messageYjsSyncStep1) return;
    const update = decoding.readVarUint8Array(decoder);
    if (step === messageYjsUpdate) return { type: "update", update };
    if (step !== messageYjsSyncStep2 || !access)
      throw new Error("Missing file access");
    return { ...access, type: "sync", update };
  };
}
