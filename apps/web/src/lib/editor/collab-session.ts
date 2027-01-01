import { Store } from "@tanstack/react-store";
import YProvider from "y-partyserver/provider";
import * as Y from "yjs";

import type { TextDelta } from "./latex/analysis/analysis.ts";
import { personColor } from "./person-color.ts";
import { ACCESS_REVOKED } from "./protocol.ts";

/** Edits are confirmed once typing pauses for this long. */
const CONFIRM_AFTER_MS = 500;

interface CollabSessionOptions {
  projectId: string;
  nodeId: string;
  /** Names this tab, so that others can follow its cursor. */
  clientId: string;
  userId: string;
  userName: string;
  /** Without `changes`, the whole text is new. */
  onTextChange?: (
    text: Y.Text,
    isLocal: boolean,
    changes?: readonly TextDelta[],
  ) => void;
  /** Reports whether the server has yet to confirm local edits. */
  onPendingChange?: (pending: boolean) => void;
}

interface SessionStatus {
  /** The document has loaded. It stays so while the connection is lost. */
  ready: boolean;
  /** The file's saved revision changed while it had unsaved edits. */
  conflicted: boolean;
  /** The server let go of this document for good. */
  revoked: boolean;
}

export interface CollabSession {
  status: Store<SessionStatus>;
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

/** Where a tab's cursor is in the document, while it has one there. */
export function cursorOf(
  { awareness, doc, ytext }: CollabSession,
  clientId: string,
) {
  for (const { user, cursor } of awareness.getStates().values()) {
    if (user?.clientId !== clientId || !cursor) continue;
    const head = Y.createAbsolutePositionFromRelativePosition(cursor.head, doc);
    if (head?.type === ytext) return head.index;
  }
}

/** The edits of one event. Each is a place in the text that those before it leave. */
export function textChanges({ delta }: Y.YTextEvent): TextDelta[] {
  const changes: TextDelta[] = [];
  let at = 0;
  for (const { retain = 0, insert, delete: deleted } of delta) {
    at += retain;
    if (deleted) changes.push({ from: at, to: at + deleted, insert: "" });
    if (typeof insert !== "string") continue;
    changes.push({ from: at, to: at, insert });
    at += insert.length;
  }
  return changes;
}

export function createCollabSession(opts: CollabSessionOptions): CollabSession {
  const doc = new Y.Doc();
  const ytext = doc.getText("content");
  const undoManager = new Y.UndoManager(ytext);
  const status = new Store<SessionStatus>({
    ready: false,
    conflicted: false,
    revoked: false,
  });
  const update = (changes: Partial<SessionStatus>) =>
    status.setState((state) => ({ ...state, ...changes }));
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
    event: Y.YTextEvent,
    transaction: Y.Transaction,
  ) => {
    if (transaction.local) {
      if (confirmed === edits) opts.onPendingChange?.(true);
      edits++;
      confirmSoon();
    }
    if (status.state.ready && !closing)
      opts.onTextChange?.(ytext, transaction.local, textChanges(event));
  };
  ytext.observe(handleYTextChange);

  provider.awareness.setLocalStateField("user", {
    clientId: opts.clientId,
    name: opts.userName,
    color: personColor(opts.userId),
  });

  provider.on("custom-message", (message: string) => {
    const [kind, id = ""] = message.split(":");
    if (kind === "draft-conflict") update({ conflicted: true });
    if (kind === "draft-settled") update({ conflicted: false });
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
      update({ revoked: true });
    }
  });
  provider.on("sync", (synced: boolean) => {
    if (!synced || status.state.ready) return;
    opts.onTextChange?.(ytext, false);
    update({ ready: true });
  });
  void provider.connect();

  return {
    status,
    doc,
    ytext,
    undoManager,
    awareness: provider.awareness,
    provider,
    flush,
    async close() {
      closing = true;
      clearTimeout(confirmation);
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
