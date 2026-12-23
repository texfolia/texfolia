import YProvider from "y-partyserver/provider";
import * as Y from "yjs";

interface CollabPeer {
  clientId: string;
  userId: string;
  name: string;
  color: string;
  nodeId: string;
}

interface CollabSessionOptions {
  projectId: string;
  nodeId: string;
  initialContent: string;
  collaborative: boolean;
  onReady?: () => void;
  onDraftConflict?: (conflicted: boolean) => void;
  userId: string;
  userName: string;
  color: string;
  onPeersChange?: (peers: CollabPeer[]) => void;
  onTextChange?: (text: string, isLocal: boolean) => void;
}

export interface CollabSession {
  doc: Y.Doc;
  ytext: Y.Text;
  undoManager: Y.UndoManager;
  awareness: YProvider["awareness"];
  provider: YProvider;
  destroy(): void;
}

export function createCollabSession(opts: CollabSessionOptions): CollabSession {
  const doc = new Y.Doc();
  const ytext = doc.getText("content");
  const undoManager = new Y.UndoManager(ytext);

  if (!opts.collaborative) ytext.insert(0, opts.initialContent);
  let ready = !opts.collaborative;

  const handleYTextChange = (
    _event: Y.YTextEvent,
    transaction: Y.Transaction,
  ) => {
    if (!ready) return;
    const isLocal =
      transaction.local && transaction.origin !== "external-write";
    opts.onTextChange?.(ytext.toString(), isLocal);
  };
  ytext.observe(handleYTextChange);

  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  const provider = new YProvider(window.location.host, opts.nodeId, doc, {
    prefix: `/api/collaboration/${opts.projectId}/${opts.nodeId}`,
    disableBc: true,
    protocol,
    connect: false,
    maxBackoffTime: 10_000,
  });

  provider.awareness.setLocalStateField("user", {
    userId: opts.userId,
    name: opts.userName,
    color: opts.color,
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
  if (opts.collaborative) {
    provider.on("custom-message", (message: string) => {
      if (message === "draft-conflict") opts.onDraftConflict?.(true);
      if (message === "draft-settled") opts.onDraftConflict?.(false);
    });
    provider.on("sync", (synced: boolean) => {
      if (!synced || ready) return;
      ready = true;
      opts.onTextChange?.(ytext.toString(), false);
      opts.onReady?.();
    });
    provider.connect();
  } else {
    opts.onReady?.();
  }

  return {
    doc,
    ytext,
    undoManager,
    awareness: provider.awareness,
    provider,
    destroy() {
      ytext.unobserve(handleYTextChange);
      provider.awareness.off("change", emitPeers);
      provider.destroy();
      undoManager.destroy();
      doc.destroy();
    },
  };
}
