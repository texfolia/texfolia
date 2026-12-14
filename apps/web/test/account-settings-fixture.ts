import * as Y from "yjs";

import {
  decodeMultiplexClientMessage,
  encodeMultiplexServerMessage,
} from "~/features/collaboration/protocol";

type Socket = { send(message: Uint8Array | string): unknown };

/**
 * settings.json and keybindings.json for browser suites: the account room's
 * protocol, held in memory. Route `/api/account/settings` sockets to it.
 */
export function accountSettingsFixture() {
  const docs = new Map(
    ["settings", "keybindings"].map((id) => {
      const doc = new Y.Doc();
      doc.getText("source").insert(0, "{}\n");
      return [id, doc] as const;
    }),
  );
  const sockets = new Set<Socket>();
  return {
    /** Replaces a document's text, as another device would. */
    set(id: "settings" | "keybindings", value: string) {
      const doc = docs.get(id);
      if (!doc) return;
      const before = Y.encodeStateVector(doc);
      const text = doc.getText("source");
      doc.transact(() => {
        text.delete(0, text.length);
        text.insert(0, value);
      });
      const update = Y.encodeStateAsUpdate(doc, before);
      for (const socket of sockets)
        socket.send(
          encodeMultiplexServerMessage({ type: "update", nodeId: id, update }),
        );
    },
    docs,
    path: "/api/account/settings",
    text: (id: "settings" | "keybindings") =>
      docs.get(id)?.getText("source").toString() ?? "",
    open: (socket: Socket) => void sockets.add(socket),
    close: (socket: Socket) => void sockets.delete(socket),
    message(socket: Socket, raw: string | Buffer) {
      if (raw === "ping") return void socket.send("pong");
      const message = decodeMultiplexClientMessage(raw);
      const doc = docs.get(message.nodeId);
      if (!doc) return;
      const send = (
        to: Socket,
        value: Parameters<typeof encodeMultiplexServerMessage>[0],
      ) => to.send(encodeMultiplexServerMessage(value));
      if (message.type === "sync")
        send(socket, {
          type: "sync",
          nodeId: message.nodeId,
          update: Y.encodeStateAsUpdate(doc, message.vector),
          vector: Y.encodeStateVector(doc),
          dirty: false,
          objectKey: null,
          canWrite: true,
          user: { name: "Settings test", color: "#123456" },
        });
      else if (message.type === "update") {
        Y.applyUpdate(doc, message.update);
        for (const other of sockets)
          if (other !== socket)
            send(other, {
              type: "update",
              nodeId: message.nodeId,
              update: message.update,
            });
      } else if (message.type === "save")
        send(socket, {
          type: "saved",
          nodeId: message.nodeId,
          id: message.id,
          value: doc.getText("source").toString(),
          objectKey: null,
          updatedAt: Date.now(),
        });
    },
  };
}
