import YProvider from "y-partyserver/provider";
import * as Y from "yjs";

export interface CollabPeer {
  clientId: string;
  userId: string;
  name: string;
  color: string;
  nodeId: string;
}

export interface CollabSessionOptions {
  projectId: string;
  nodeId: string;
  initialContent: string;
  userId: string;
  userName: string;
  color: string;
  enabled: boolean;
  onPeersChange?: (peers: CollabPeer[]) => void;
  onTextChange?: (text: string, isLocal: boolean) => void;
}

export interface CollabSession {
  doc: Y.Doc;
  ytext: Y.Text;
  undoManager: Y.UndoManager;
  awareness: YProvider["awareness"] | null;
  provider: YProvider | null;
  destroy(): void;
}

/**
 * Manages a single Yjs document + `y-partyserver` WebSocket provider for a
 * project file node. Falls back gracefully to local-only Yjs editing when the
 * collaboration Durable Object is unavailable (e.g. standalone `vite dev`).
 */
export function createCollabSession(opts: CollabSessionOptions): CollabSession {
  const doc = new Y.Doc();
  const ytext = doc.getText("content");
  const undoManager = new Y.UndoManager(ytext);

  let provider: YProvider | null = null;
  let seeded = false;

  const seedIfEmpty = () => {
    if (seeded) return;
    seeded = true;
    if (ytext.length === 0 && opts.initialContent.length > 0) {
      doc.transact(() => {
        ytext.insert(0, opts.initialContent);
      }, "seed");
    }
  };

  const handleYTextChange = (
    _event: Y.YTextEvent,
    transaction: Y.Transaction,
  ) => {
    if (transaction.origin === "seed") return;
    const isLocal =
      transaction.local && transaction.origin !== "external-write";
    opts.onTextChange?.(ytext.toString(), isLocal);
  };
  ytext.observe(handleYTextChange);

  if (opts.enabled && typeof window !== "undefined") {
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    provider = new YProvider(window.location.host, opts.nodeId, doc, {
      prefix: `/api/collaboration/${opts.projectId}/${opts.nodeId}`,
      disableBc: true,
      protocol,
      connect: true,
      maxBackoffTime: 10_000,
    });

    provider.awareness.setLocalStateField("user", {
      userId: opts.userId,
      name: opts.userName,
      color: opts.color,
      nodeId: opts.nodeId,
    });

    const emitPeers = () => {
      if (!provider || !opts.onPeersChange) return;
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
    provider.on("sync", (isSynced: boolean) => {
      if (isSynced) seedIfEmpty();
    });

    // If the collaboration service is unavailable (e.g. local vite dev), seed
    // the local document after a brief grace window so editing works immediately.
    const fallbackTimer = setTimeout(() => {
      if (!provider?.synced) seedIfEmpty();
    }, 600);

    const origDestroy = () => {
      clearTimeout(fallbackTimer);
      ytext.unobserve(handleYTextChange);
      provider?.awareness.off("change", emitPeers);
      provider?.destroy();
      undoManager.destroy();
      doc.destroy();
    };

    return {
      doc,
      ytext,
      undoManager,
      awareness: provider.awareness,
      provider,
      destroy: origDestroy,
    };
  }

  seedIfEmpty();
  return {
    doc,
    ytext,
    undoManager,
    awareness: null,
    provider: null,
    destroy() {
      ytext.unobserve(handleYTextChange);
      undoManager.destroy();
      doc.destroy();
    },
  };
}
