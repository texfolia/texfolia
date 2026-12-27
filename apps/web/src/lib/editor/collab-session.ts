import YProvider from "y-partyserver/provider";
import * as Y from "yjs";

import { personColor } from "./person-color.ts";
import { ACCESS_REVOKED } from "./protocol.ts";

/** Edits are confirmed once typing pauses for this long. */
const CONFIRM_AFTER_MS = 500;

export interface CollabPeer {
  clientId: string;
  userId: string;
  name: string;
  color: string;
  nodeId: string;
}

interface CollabSessionOptions {
  projectId: string;
  nodeId: string;
  onReady?: () => void;
  onDraftConflict?: (conflicted: boolean) => void;
  userId: string;
  userName: string;
  onPeersChange?: (peers: CollabPeer[]) => void;
  onTextChange?: (text: string, isLocal: boolean) => void;
  /** Reports whether the server has yet to confirm local edits. */
  onPendingChange?: (pending: boolean) => void;
}

export interface CollabSession {
  doc: Y.Doc;
  ytext: Y.Text;
  undoManager: Y.UndoManager;
  awareness: YProvider["awareness"];
  provider: YProvider;
  /** Resolves once the server has stored every edit made here so far. */
  flush(): Promise<void>;
  /** Disconnects after delivering the last edits. */
  close(): Promise<void>;
}

export function createCollabSession(opts: CollabSessionOptions): CollabSession {
  const doc = new Y.Doc();
  const ytext = doc.getText("content");
  const undoManager = new Y.UndoManager(ytext);
  let loaded = false;
  let closing = false;

  const provider = new YProvider(window.location.host, opts.nodeId, doc, {
    prefix: `/api/collaboration/${opts.projectId}/${opts.nodeId}`,
    disableBc: true,
    protocol: window.location.protocol === "https:" ? "wss" : "ws",
    connect: false,
    maxBackoffTime: 10_000,
  });

  // The server says "ready" when it accepts edits and has asked for those it
  // missed. Everything sent before a "sync" request has arrived with it.
  let ready = Promise.withResolvers<void>();
  let accepting = false;
  let edits = 0;
  let confirmed = 0;
  let requests = 0;
  const waiting = new Map<string, PromiseWithResolvers<void>>();
  let confirmation: ReturnType<typeof setTimeout> | undefined;

  async function flush() {
    clearTimeout(confirmation);
    if (confirmed === edits) return;
    if (!accepting)
      throw new Error("Your latest edits are not saved. Reconnecting…");
    const upTo = edits;
    const id = String(++requests);
    const reply = Promise.withResolvers<void>();
    waiting.set(id, reply);
    provider.sendMessage(`sync:${id}`);
    await reply.promise;
    confirmed = Math.max(confirmed, upTo);
    if (confirmed === edits) opts.onPendingChange?.(false);
  }

  function confirmSoon() {
    clearTimeout(confirmation);
    // A failure leaves the edits pending, and reconnecting confirms them.
    confirmation = setTimeout(
      () => void flush().catch(() => {}),
      CONFIRM_AFTER_MS,
    );
  }

  function disconnected() {
    if (!accepting && !waiting.size) return;
    accepting = false;
    ready = Promise.withResolvers();
    for (const reply of waiting.values())
      reply.reject(new Error("The connection closed before edits were saved."));
    waiting.clear();
  }

  const handleYTextChange = (
    _event: Y.YTextEvent,
    transaction: Y.Transaction,
  ) => {
    if (transaction.local) {
      if (confirmed === edits) opts.onPendingChange?.(true);
      edits++;
      confirmSoon();
    }
    if (loaded && !closing)
      opts.onTextChange?.(ytext.toString(), transaction.local);
  };
  ytext.observe(handleYTextChange);

  provider.awareness.setLocalStateField("user", {
    userId: opts.userId,
    name: opts.userName,
    color: personColor(opts.userId),
    nodeId: opts.nodeId,
  });

  const emitPeers = () => {
    if (!opts.onPeersChange) return;
    const peers: CollabPeer[] = [];
    for (const [cid, state] of provider.awareness.getStates()) {
      if (cid === provider.awareness.clientID) continue;
      const user = state?.user as
        | { userId?: string; name?: string; color?: string; nodeId?: string }
        | undefined;
      if (!user?.name) continue;
      peers.push({
        clientId: String(cid),
        userId: user.userId ?? String(cid),
        name: user.name,
        color: user.color ?? "#2563eb",
        nodeId: user.nodeId ?? opts.nodeId,
      });
    }
    opts.onPeersChange(peers);
  };
  provider.awareness.on("change", emitPeers);

  provider.on("custom-message", (message: string) => {
    const [kind, id = ""] = message.split(":");
    if (kind === "draft-conflict") opts.onDraftConflict?.(true);
    if (kind === "draft-settled") opts.onDraftConflict?.(false);
    if (kind === "ready") {
      accepting = true;
      ready.resolve();
      if (confirmed !== edits) confirmSoon();
    }
    if (kind === "synced") waiting.get(id)?.resolve();
    if (kind === "sync-failed")
      waiting.get(id)?.reject(new Error("The server could not save edits."));
    if (kind === "synced" || kind === "sync-failed") waiting.delete(id);
  });
  provider.on("connection-close", (event: CloseEvent) => {
    disconnected();
    if (event.code === ACCESS_REVOKED) {
      provider.shouldConnect = false;
      ready.reject(new Error("You can no longer edit this file."));
      ready.promise.catch(() => {});
    }
  });
  provider.on("sync", (synced: boolean) => {
    if (!synced || loaded) return;
    loaded = true;
    opts.onTextChange?.(ytext.toString(), false);
    opts.onReady?.();
  });
  void provider.connect();

  return {
    doc,
    ytext,
    undoManager,
    awareness: provider.awareness,
    provider,
    flush,
    async close() {
      closing = true;
      clearTimeout(confirmation);
      provider.awareness.off("change", emitPeers);
      provider.awareness.setLocalState(null);
      try {
        while (confirmed !== edits) {
          await ready.promise;
          await flush().catch((error: unknown) => {
            // A dropped connection delivers them once it is back.
            if (accepting) throw error;
          });
        }
      } catch {
        // Access was revoked or the server refused, so nothing more can be done.
      } finally {
        ytext.unobserve(handleYTextChange);
        provider.destroy();
        undoManager.destroy();
        doc.destroy();
      }
    },
  };
}
