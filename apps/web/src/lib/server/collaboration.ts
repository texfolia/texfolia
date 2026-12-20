import * as Y from "yjs";

interface RoomDoc {
  doc: Y.Doc;
  listeners: Set<(update: Uint8Array) => void>;
  peers: Map<
    string,
    {
      userId: string;
      name: string;
      color: string;
      nodeId: string;
      seenAt: number;
    }
  >;
  updatedAt: number;
}

const globalStore = globalThis as unknown as {
  __texfoliaCollabRooms?: Map<string, RoomDoc>;
};
const rooms = (globalStore.__texfoliaCollabRooms ??= new Map<
  string,
  RoomDoc
>());

function roomKey(projectId: string, nodeId: string) {
  return `${projectId}:${nodeId}`;
}

export function getOrCreateLocalRoom(
  projectId: string,
  nodeId: string,
  initialText?: string,
): RoomDoc {
  const key = roomKey(projectId, nodeId);
  let room = rooms.get(key);
  if (!room) {
    const doc = new Y.Doc();
    if (initialText) {
      doc.getText("content").insert(0, initialText);
    }
    room = {
      doc,
      listeners: new Set(),
      peers: new Map(),
      updatedAt: Date.now(),
    };
    rooms.set(key, room);
  }
  return room;
}

export function applyLocalUpdate(
  projectId: string,
  nodeId: string,
  update: Uint8Array,
): Uint8Array {
  const room = getOrCreateLocalRoom(projectId, nodeId);
  Y.applyUpdate(room.doc, update);
  room.updatedAt = Date.now();
  for (const listener of room.listeners) listener(update);
  return Y.encodeStateAsUpdate(room.doc);
}

export function encodeLocalState(
  projectId: string,
  nodeId: string,
  initialText?: string,
): Uint8Array {
  const room = getOrCreateLocalRoom(projectId, nodeId, initialText);
  return Y.encodeStateAsUpdate(room.doc);
}

export function syncLocalRoomText(
  projectId: string,
  nodeId: string,
  nextText: string,
) {
  const room = rooms.get(roomKey(projectId, nodeId));
  if (!room) return;
  const ytext = room.doc.getText("content");
  if (ytext.toString() === nextText) return;
  room.doc.transact(() => {
    ytext.delete(0, ytext.length);
    ytext.insert(0, nextText);
  });
}

export function touchPeer(
  projectId: string,
  nodeId: string,
  clientId: string,
  peer: { userId: string; name: string; color: string },
) {
  const room = getOrCreateLocalRoom(projectId, nodeId);
  room.peers.set(clientId, { ...peer, nodeId, seenAt: Date.now() });
  const cutoff = Date.now() - 20_000;
  for (const [id, info] of room.peers) {
    if (info.seenAt < cutoff) room.peers.delete(id);
  }
  return Array.from(room.peers.entries()).map(([id, info]) => ({
    clientId: id,
    ...info,
  }));
}
