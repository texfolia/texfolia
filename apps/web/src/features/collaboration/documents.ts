import { unsyncedDocuments } from "./cache";
import { CollaborationConnection } from "./connection";
import { CollaborativeFile } from "./file";

type FileOptions = ConstructorParameters<typeof CollaborativeFile>[0];
type Saved = Parameters<NonNullable<FileOptions["onSaved"]>>[0];

/**
 * The live documents of one project. A document connects while something holds
 * it, such as an open tab. After its last hold is released it stays connected
 * until its edits are saved, then closes.
 */
export class CollaborativeDocuments {
  private files = new Map<string, CollaborativeFile>();
  private holds = new Map<string, number>();
  private closing = new Map<string, ReturnType<typeof setTimeout>>();
  private saving = new Set<string>();
  // Documents held until they synchronize edits cached by an earlier session.
  private recovering = new Set<string>();
  private recoveryStarted = false;
  private destroyed = false;
  private connection: CollaborationConnection;
  private ownsConnection: boolean;
  private project = {
    textIds: new Set<string>() as ReadonlySet<string>,
    deleted: new Set<string>() as ReadonlySet<string>,
    canWrite: false,
  };

  constructor(
    private options: Pick<FileOptions, "projectId" | "userId"> & {
      /** Shared multiplexed project socket; created automatically when omitted. */
      connection?: CollaborationConnection;
      /** How long a released document stays connected, so reopening is cheap. */
      closeDelayMs?: number;
      onLocalEdit?: (id: string) => void;
      onChange: (id: string, value: string, local: boolean | undefined) => void;
      onSaved: (id: string, saved: Saved, file: CollaborativeFile) => void;
      /** Called before a document closes, while its text can still be read. */
      onClose: (id: string, file: CollaborativeFile) => void;
      /** Called when a document opens, first loads its text, or closes. */
      onDocuments: () => void;
    },
  ) {
    this.ownsConnection = !options.connection;
    this.connection =
      options.connection ?? new CollaborationConnection(options.projectId);
  }

  /** Applies the project's files and access, opening held documents. */
  update(project: {
    textIds: ReadonlySet<string>;
    deleted: ReadonlySet<string>;
    canWrite: boolean;
  }) {
    this.destroyed = false;
    this.project = project;
    for (const file of this.files.values())
      file.refreshAccess(project.canWrite);
    for (const id of this.holds.keys()) this.open(id);
    for (const id of project.deleted) {
      this.recovering.delete(id);
      // Keep deleted documents and their panels available for copying/recovery.
      // Retiring stops reconnects without discarding the IndexedDB document.
      this.files.get(id)?.retire();
      this.scheduleClose(id);
    }
    if (project.canWrite && !this.recoveryStarted) {
      this.recoveryStarted = true;
      this.recover();
    }
  }

  get(id: string) {
    return this.files.get(id);
  }

  snapshot(): ReadonlyMap<string, CollaborativeFile> {
    return new Map(this.files);
  }

  /** Connects a document until the returned function is called. */
  hold(id: string) {
    this.holds.set(id, (this.holds.get(id) ?? 0) + 1);
    this.open(id);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const count = (this.holds.get(id) ?? 1) - 1;
      if (count) this.holds.set(id, count);
      else this.holds.delete(id);
      this.scheduleClose(id);
    };
  }

  /**
   * Edits a document, connecting it first when it is not open. An edit that
   * depends on the latest text waits for the server's, not a cached copy.
   */
  async edit(
    id: string,
    run: (file: CollaborativeFile) => void | Promise<void>,
    { latest = false }: { latest?: boolean } = {},
  ) {
    const release = this.hold(id);
    try {
      const file = this.files.get(id);
      if (!file) throw new Error("This file is not available for editing.");
      await (latest ? file.whenConnected() : file.whenReady());
      await run(file);
      // Not typing: callers read the new text right away, and peers see it.
      file.flushText();
      file.sendPending();
    } finally {
      release();
    }
  }

  /**
   * Waits until every document in use, and every one with unsaved edits, is
   * connected, and returns them. Other files have no edits from this browser.
   */
  async synchronize() {
    const current = [...this.files].filter(
      ([id, file]) =>
        !this.project.deleted.has(id) &&
        (this.held(id) || file.hasPendingEdits()),
    );
    await Promise.all(current.map(([, file]) => file.whenConnected()));
    return new Map(current);
  }

  /**
   * Reports every document's edits that still wait for typing to pause, and
   * sends the ones still waiting to go out.
   */
  flush() {
    for (const file of this.files.values()) {
      file.flushText();
      file.sendPending();
    }
  }

  destroy() {
    this.destroyed = true;
    for (const timer of this.closing.values()) clearTimeout(timer);
    this.closing.clear();
    this.recovering.clear();
    this.recoveryStarted = false;
    for (const file of this.files.values()) file.destroy();
    this.files.clear();
    if (this.ownsConnection) this.connection.destroy();
  }

  private held(id: string) {
    return this.holds.has(id) || this.recovering.has(id);
  }

  private open(id: string) {
    clearTimeout(this.closing.get(id));
    this.closing.delete(id);
    if (
      this.destroyed ||
      this.files.has(id) ||
      !this.project.textIds.has(id) ||
      this.project.deleted.has(id)
    )
      return;
    let initialized = false;
    const file: CollaborativeFile = new CollaborativeFile({
      projectId: this.options.projectId,
      nodeId: id,
      userId: this.options.userId,
      canWrite: this.project.canWrite,
      connection: this.connection,
      debounceText: true,
      onLocalEdit: () => this.options.onLocalEdit?.(id),
      onSaved: (saved) => {
        this.options.onSaved(id, saved, file);
        this.scheduleClose(id);
      },
      onChange: (value, local) => {
        this.options.onChange(id, value, local);
        if (!initialized) {
          initialized = true;
          this.options.onDocuments();
        }
        if (file.getStatus().connected) this.recovering.delete(id);
        this.scheduleClose(id);
      },
    });
    this.files.set(id, file);
    this.options.onDocuments();
  }

  private scheduleClose(id: string) {
    if (this.held(id) || !this.files.has(id)) return;
    clearTimeout(this.closing.get(id));
    this.closing.set(
      id,
      setTimeout(() => {
        this.closing.delete(id);
        this.close(id);
      }, this.options.closeDelayMs ?? 2000),
    );
  }

  private close(id: string) {
    const file = this.files.get(id);
    if (!file || this.held(id) || this.saving.has(id)) return;
    file.flushText();
    if (!file.hasPendingEdits()) {
      this.files.delete(id);
      this.options.onClose(id, file);
      file.destroy();
      this.options.onDocuments();
      return;
    }
    // Offline documents stay open, and try again after they synchronize.
    if (!file.getStatus().connected) return;
    this.saving.add(id);
    file.save().then(
      () => {
        this.saving.delete(id);
        this.close(id);
      },
      // The edits stay open, so the next save includes them.
      () => this.saving.delete(id),
    );
  }

  // Merges edits that an earlier session cached but never synchronized.
  private recover() {
    for (const id of unsyncedDocuments(this.options))
      if (this.project.textIds.has(id)) {
        this.recovering.add(id);
        this.open(id);
      }
  }
}
