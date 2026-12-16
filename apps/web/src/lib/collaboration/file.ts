import * as v from "valibot";
import { IndexeddbPersistence } from "y-indexeddb";
import YProvider from "y-partyserver/provider";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import {
  collaborationCachePrefix,
  documentCachingStopped,
  markUnsynced,
  removeMarkers,
  stopDocumentCaching,
  unsyncedMarker,
  unsyncedMarkers,
} from "./cache";
import { fileMessageSchema, type FileMessage, type Person } from "./protocol";

type Saved = Extract<FileMessage, { type: "saved" }>;
/** How long the text waits for typing to pause before it is reported. */
const textDelayMs = 150;
/** The longest continuous typing waits before its text is reported. */
const textMaxWaitMs = 1000;
/** A place in the text that moves with the edits made around it. */
export type TextPosition = Y.RelativePosition;
type FileStatus = {
  ready: boolean;
  connected: boolean;
  canWrite: boolean;
  error: string;
  /** Everyone with a file open in this project, while connected. */
  people: readonly Person[];
};

export class CollaborativeFile {
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText("source");
  readonly awareness = new Awareness(this.doc);
  // Lives with the file rather than the editor so undo history survives the
  // editor unmounting while its tab is hidden.
  readonly undoManager = new Y.UndoManager(this.text);
  get nodeId() {
    return this.options.nodeId;
  }
  private persistence: IndexeddbPersistence | undefined;
  private provider?: YProvider;
  private access?: Extract<FileMessage, { type: "access" }>;
  private stopped = false;
  private destroyed = false;
  private synchronized = false;
  private listeners = new Set<() => void>();
  // Every document change bumps the revision; a save or clean sync records the
  // revision and object key the server has persisted.
  private revision = 0;
  private savedRevision = 0;
  private savedObjectKey: string | null | undefined;
  // Local edits count separately, up to the last one the server acknowledged.
  private localRevision = 0;
  private acknowledgedRevision = 0;
  // Markers for unsynced edits that this document's cache includes.
  private markers = new Set<string>();
  // Changes not yet reported to `onChange`, while typing continues.
  private pendingText: { local: boolean; since: number } | undefined;
  private textTimer: ReturnType<typeof setTimeout> | undefined;
  private status: FileStatus;
  // Callers of `whenReady` and `whenConnected` still waiting.
  private waiting = new Set<(error: Error) => void>();
  private saves = new Map<
    string,
    {
      resolve: (saved: Saved) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
      revision: number;
      localRevision: number;
    }
  >();

  constructor(
    private options: {
      projectId: string;
      nodeId: string;
      userId: string;
      canWrite: boolean;
      // Anonymous share-link guests have no presence. Their HttpOnly share
      // cookie authenticates the socket.
      anonymous?: boolean;
      /**
       * Reports the whole text after it changes. `local` is true when this tab
       * made one of the edits, not a peer or the cache.
       */
      onChange: (value: string, local?: boolean) => void;
      /**
       * Waits for typing to pause before reporting edits, since reading the
       * whole text on every keystroke costs time in long files. Off when unset.
       */
      debounceText?: boolean;
      onLocalEdit?: () => void;
      onSaved?: (saved: Saved) => void;
    },
  ) {
    this.status = {
      ready: false,
      connected: false,
      canWrite: options.canWrite,
      error: "",
      people: [],
    };
    this.awareness.setLocalState(null);
    this.doc.on("update", this.documentChanged);
    window.addEventListener("offline", this.offline);
    window.addEventListener("online", this.online);
    this.start();
  }

  refreshAccess(canWrite: boolean) {
    if (this.options.canWrite === canWrite) return;
    this.options.canWrite = canWrite;
    if (!canWrite) this.setStatus({ canWrite: false });
    this.disconnect();
    this.connect();
  }

  getStatus = () => this.status;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private setStatus(next: Partial<FileStatus>) {
    this.status = { ...this.status, ...next };
    for (const listener of this.listeners) listener();
  }

  // Load persisted edits before the provider exchanges state vectors.
  private start() {
    if (this.options.canWrite && typeof indexedDB !== "undefined") {
      try {
        this.persistence = new IndexeddbPersistence(
          `${collaborationCachePrefix(this.options.userId)}${this.options.projectId}.${this.options.nodeId}`,
          this.doc,
        );
        void this.loadCache(this.persistence).finally(() => this.connect());
        return;
      } catch {
        this.cacheFailed();
      }
    }
    this.connect();
  }

  private async loadCache(persistence: IndexeddbPersistence) {
    try {
      await persistence.whenSynced;
      if (this.stopped) return;
      for (const marker of unsyncedMarkers(this.options))
        this.markers.add(marker);
      persistence.db?.addEventListener("versionchange", (event) => {
        if (event.newVersion !== null) return;
        stopDocumentCaching();
        this.destroy();
        window.location.replace("/");
      });
      const initialized = await persistence.get("initialized");
      if (this.destroyed) return;
      if (initialized === 1 && !this.status.ready) {
        this.setStatus({ ready: true });
        this.options.onChange(this.text.toString());
      }
      if (this.markers.size) this.localRevision++;
    } catch {
      this.cacheFailed();
    }
  }

  private cacheFailed() {
    if (this.destroyed) return;
    this.setStatus({
      error:
        "Offline collaboration could not be cached. Keep this page open until connected.",
    });
  }

  private documentChanged = (_update: Uint8Array, origin: unknown) => {
    this.revision++;
    const local = !(origin instanceof YProvider) && origin !== this.persistence;
    if (local) {
      this.options.onLocalEdit?.();
      this.localRevision++;
      // localStorage writes block, so only the first edit since the server
      // acknowledged the last ones writes the marker.
      if (
        this.persistence &&
        !documentCachingStopped() &&
        !this.markers.has(unsyncedMarker(this.options, this.doc.clientID))
      )
        this.markers.add(markUnsynced(this.options, this.doc.clientID));
    }
    if (this.status.ready) this.textChanged(local);
  };

  private textChanged(local: boolean) {
    if (!this.options.debounceText) {
      this.options.onChange(this.text.toString(), local);
      return;
    }
    const now = performance.now();
    this.pendingText ??= { local: false, since: now };
    this.pendingText.local ||= local;
    clearTimeout(this.textTimer);
    this.textTimer = setTimeout(
      this.flushText,
      Math.max(
        0,
        Math.min(textDelayMs, this.pendingText.since + textMaxWaitMs - now),
      ),
    );
  }

  /** Reports edits still waiting for typing to pause, if there are any. */
  flushText = () => {
    this.reportPendingText();
  };

  // Takes `value` when the caller already read the text.
  private reportPendingText(value?: string) {
    clearTimeout(this.textTimer);
    const pending = this.pendingText;
    this.pendingText = undefined;
    if (pending && !this.destroyed)
      this.options.onChange(value ?? this.text.toString(), pending.local);
  }

  private offline = () => this.disconnect();
  private online = () => this.connect();

  private detach() {
    this.provider?.destroy();
    this.provider = undefined;
  }

  private resetConnectionState() {
    this.synchronized = false;
    this.access = undefined;
    this.setStatus({ connected: false, people: [] });
    for (const pending of this.saves.values()) {
      clearTimeout(pending.timer);
      pending.reject(
        new Error("Disconnected. Your edits will merge when reconnected."),
      );
    }
    this.saves.clear();
  }

  private disconnect() {
    this.detach();
    this.resetConnectionState();
  }

  private synced() {
    const access = this.access;
    if (!access || !this.provider?.synced || this.stopped || this.synchronized)
      return;
    this.synchronized = true;
    this.savedRevision =
      access.dirty || this.hasPendingEdits() ? -1 : this.revision;
    this.savedObjectKey = access.objectKey;
    if (!this.options.anonymous)
      this.awareness.setLocalState({
        ...this.awareness.getLocalState(),
        user: access.user,
      });
    this.setStatus({
      ready: true,
      connected: true,
      canWrite: access.canWrite,
      error: "",
    });
    const value = this.text.toString();
    this.reportPendingText(value);
    this.options.onChange(value);
    void this.persistence
      ?.set("initialized", 1)
      .catch(() => this.cacheFailed());
  }

  private handleMessage(data: FileMessage) {
    switch (data.type) {
      case "access":
        this.access = data;
        this.synced();
        break;
      case "saved": {
        this.setStatus({ error: "" });
        const pending = this.saves.get(data.id);
        if (pending) {
          clearTimeout(pending.timer);
          this.savedRevision = pending.revision;
          this.savedObjectKey = data.objectKey;
          this.acknowledge(pending.localRevision);
        }
        this.options.onSaved?.(data);
        pending?.resolve(data);
        this.saves.delete(data.id);
        break;
      }
      case "people":
        this.setStatus({ people: data.people });
        break;
      case "error": {
        this.setStatus({
          error: data.message,
          ...(data.message === "Viewers cannot edit documents"
            ? { canWrite: false }
            : {}),
        });
        const pending = data.id ? this.saves.get(data.id) : undefined;
        if (pending && data.id) {
          clearTimeout(pending.timer);
          pending.reject(new Error(data.message));
          this.saves.delete(data.id);
        }
        break;
      }
    }
  }

  private connect() {
    if (this.stopped || this.provider || navigator.onLine === false) return;
    const url = new URL(window.location.href);
    const provider = new YProvider(url.host, this.options.nodeId, this.doc, {
      prefix: `/api/collaboration/${this.options.projectId}`,
      protocol: url.protocol === "https:" ? "wss" : "ws",
      params: {
        nodeId: this.options.nodeId,
        clientId: String(this.doc.clientID),
      },
      awareness: this.awareness,
      WebSocketPolyfill: WebSocket,
      disableBc: true,
      connect: false,
    });
    this.provider = provider;
    provider.on("custom-message", (raw: string) => {
      if (this.provider !== provider) return;
      this.handleMessage(v.parse(fileMessageSchema, JSON.parse(raw)));
    });
    provider.on("sync", (ready: boolean) => {
      if (this.provider !== provider) return;
      if (ready) this.synced();
      else this.resetConnectionState();
    });
    provider.on("connection-close", (event: CloseEvent) => {
      if (this.provider !== provider) return;
      if (event.code === 4004) this.retire();
      else if (event.code === 1008) {
        this.disconnect();
        this.setStatus({
          canWrite: false,
          error: "Project access was revoked.",
        });
      }
    });
    void provider.connect().then(() => {
      // The provider resolves URL parameters asynchronously.
      if (this.provider !== provider) provider.disconnect();
    });
  }

  async replace(value: string) {
    if (!this.status.ready || !this.status.canWrite)
      throw new Error("Wait for this file to synchronize before editing.");
    const { formatChanges } = await import("~/lib/editor/latex/format-changes");
    if (this.destroyed || !this.status.ready || !this.status.canWrite) return;
    this.doc.transact(() => {
      for (const change of formatChanges(
        this.text.toString(),
        value,
      ).reverse()) {
        this.text.delete(change.from, change.to - change.from);
        this.text.insert(change.from, change.insert);
      }
    });
  }

  /**
   * Applies non-overlapping UTF-16 range edits as one undoable collaborative
   * transaction. Returns false when nothing changed.
   */
  applyEdits(edits: readonly { from: number; to: number; insert: string }[]) {
    if (!this.status.ready || !this.status.canWrite)
      throw new Error("Wait for this file to synchronize before editing.");
    const current = this.text.toString();
    const effective = edits.filter(
      (edit) => current.slice(edit.from, edit.to) !== edit.insert,
    );
    if (!effective.length) return false;
    this.undoManager.stopCapturing();
    this.doc.transact(() => {
      for (const edit of [...effective].sort((a, b) => b.from - a.from)) {
        if (edit.to > edit.from)
          this.text.delete(edit.from, edit.to - edit.from);
        if (edit.insert) this.text.insert(edit.from, edit.insert);
      }
    });
    this.undoManager.stopCapturing();
    return true;
  }

  private acknowledge(localRevision: number) {
    this.acknowledgedRevision = Math.max(
      this.acknowledgedRevision,
      localRevision,
    );
    if (this.acknowledgedRevision !== this.localRevision) return;
    removeMarkers(this.markers);
    this.markers.clear();
  }

  position(index: number): TextPosition {
    return Y.createRelativePositionFromTypeIndex(this.text, index);
  }

  /** Where a position is now; 0 when its text is gone. */
  index(position: TextPosition) {
    return (
      Y.createAbsolutePositionFromRelativePosition(position, this.doc)?.index ??
      0
    );
  }

  /** Whether this browser has edits the server may still be missing. */
  hasPendingEdits() {
    return (
      !this.stopped &&
      this.status.canWrite &&
      this.localRevision !== this.acknowledgedRevision
    );
  }

  /** The object holding exactly this text, or undefined when not known. */
  savedAs() {
    return this.revision === this.savedRevision
      ? this.savedObjectKey
      : undefined;
  }

  /** Whether the server has persisted every change as `objectKey`. */
  isSaved(objectKey: string | null | undefined) {
    return (
      this.synchronized &&
      this.revision === this.savedRevision &&
      this.savedObjectKey === objectKey
    );
  }

  save(): Promise<Saved> {
    if (!this.synchronized || !this.status.canWrite)
      return Promise.reject(
        new Error(
          "Connect to collaboration before saving. Offline edits are kept in this browser.",
        ),
      );
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.saves.delete(id);
        reject(
          new Error(
            "Saving timed out. Your edits are retained; try saving again.",
          ),
        );
      }, 30_000);
      this.saves.set(id, {
        resolve,
        reject,
        timer,
        revision: this.revision,
        localRevision: this.localRevision,
      });
      // While synchronized, every local update goes out on this ordered
      // socket before the save, so the server needs no payload to persist it.
      this.provider?.sendMessage(JSON.stringify({ type: "save", id }));
    });
  }

  whenConnected() {
    return this.when(
      ({ connected, ready }) => connected && ready,
      "Wait for project files to synchronize before exporting or compiling.",
    );
  }

  /** Resolves once the text is loaded, from the server or the offline cache. */
  whenReady() {
    return this.when(
      ({ ready }) => ready,
      "Wait for this file to synchronize before editing.",
    );
  }

  private when(check: (status: FileStatus) => boolean, message: string) {
    if (!this.destroyed && check(this.status)) return Promise.resolve();
    if (this.stopped) return Promise.reject(new Error(this.stopReason()));
    return new Promise<void>((resolve, reject) => {
      const settle = () => {
        clearTimeout(timer);
        unsubscribe();
        this.waiting.delete(fail);
      };
      const fail = (error: Error) => {
        settle();
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error(message)), 10_000);
      const unsubscribe = this.subscribe(() => {
        if (!check(this.status)) return;
        settle();
        resolve();
      });
      this.waiting.add(fail);
    });
  }

  private stopReason() {
    return this.destroyed ? "This file was closed." : "This file was deleted.";
  }

  /** Nothing can become ready or connected any more. */
  private stopWaiting() {
    const reason = this.stopReason();
    for (const fail of this.waiting) fail(new Error(reason));
  }

  retire() {
    if (this.stopped) return;
    this.stopped = true;
    this.disconnect();
    this.stopWaiting();
    this.setStatus({
      canWrite: false,
      error:
        "This file was deleted. Your local text is still available to copy.",
    });
  }

  destroy() {
    if (this.destroyed) return;
    this.stopped = true;
    this.destroyed = true;
    window.removeEventListener("offline", this.offline);
    window.removeEventListener("online", this.online);
    // Tells the room before the socket closes.
    this.awareness.setLocalState(null);
    clearTimeout(this.textTimer);
    this.pendingText = undefined;
    this.detach();
    this.synchronized = false;
    this.status = {
      ...this.status,
      connected: false,
      canWrite: false,
      people: [],
    };
    for (const pending of this.saves.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Project closed"));
    }
    this.saves.clear();
    this.stopWaiting();
    this.awareness.destroy();
    this.undoManager.destroy();
    this.doc.off("update", this.documentChanged);
    void this.persistence?.destroy();
    this.listeners.clear();
    this.doc.destroy();
  }
}
