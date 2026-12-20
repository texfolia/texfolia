import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import type { Connection } from "partyserver";
import { YServer } from "y-partyserver";
import * as Y from "yjs";

import {
  awarenessFrame,
  type FileMessage,
  readAwareness,
} from "../../lib/collaboration/protocol";
import {
  checkUpdate,
  measureUsage,
  type Usage,
} from "../../lib/collaboration/usage";

const awareness = 1;

// A project hosts one YServer per loaded file. Its PartyServer owns the
// sockets, so each synchronous Yjs broadcast gets only verified recipients.
export class FileServer extends YServer<Env> {
  static override options = { hibernate: true };
  private usage?: Usage;
  private recipients = new Set<string>();
  private started?: Promise<void>;

  start() {
    return (this.started ??= Promise.resolve(this.onStart()));
  }

  override *getConnections<T>() {
    if (!this.recipients.size) return;
    for (const connection of super.getConnections<T>())
      if (this.recipients.has(connection.id)) yield connection;
  }

  deliverTo(peers: Connection[], operation: () => void) {
    this.recipients = new Set(peers.map((peer) => peer.id));
    try {
      operation();
    } finally {
      this.recipients.clear();
    }
  }

  notify(connection: Connection, message: FileMessage) {
    this.sendCustomMessage(connection, JSON.stringify(message));
  }

  cursor(
    connection: Connection,
    update: Uint8Array,
    clientId: number,
    user: { name: string; color: string },
  ) {
    // Providers may repeat a peer's awareness change.
    const decoder = decoding.createDecoder(update);
    if (
      decoding.readVarUint(decoder) !== 1 ||
      decoding.readVarUint(decoder) !== clientId
    )
      return false;
    const { clock, state } = readAwareness(update, clientId);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, awareness);
    encoding.writeVarUint8Array(
      encoder,
      awarenessFrame(clientId, clock, state && { cursor: state.cursor, user }),
    );
    this.handleMessage(connection, encoding.toUint8Array(encoder));
    return true;
  }

  // Sync replies repeat the full delete set even for a clean cached copy.
  hasChanges(bytes: Uint8Array) {
    if (bytes[0] !== 0) return true;
    const { ds } = Y.decodeUpdate(bytes);
    return (
      ds.clients.size > 0 &&
      !Y.equalDeleteSets(
        ds,
        Y.createDeleteSetFromStructStore(this.document.store),
      )
    );
  }

  applyUpdate(bytes: Uint8Array, origin?: Connection) {
    const usage = checkUpdate(
      this.document,
      this.usage ?? measureUsage(this.document),
      bytes,
    );
    // Propagate failures to the journal writer. The stock protocol handler
    // catches apply errors, which would let a rejected edit reach storage.
    Y.applyUpdate(this.document, bytes, origin);
    this.usage = usage;
  }

  resetUsage() {
    this.usage = undefined;
  }
  recordCompaction(bytes: number) {
    if (this.usage) this.usage.historyBytes = bytes;
  }
}
