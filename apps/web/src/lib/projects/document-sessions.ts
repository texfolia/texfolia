import type { CollabSession } from "#lib/editor/collab-session.ts";

interface LiveDocument {
  nodeId: string;
  session: CollabSession;
  canWrite: boolean;
  /** An editor shows it. */
  shown: boolean;
}

interface DocumentSessionsOptions {
  connect: (nodeId: string) => CollabSession;
  /** Called when a file has no live document here any more. */
  onClose: (nodeId: string) => void;
}

/**
 * The live documents of open files, and of those closed last. Going back to one
 * of these shows it at once, with its undo history.
 */
export class DocumentSessions {
  /** How many closed files stay connected. */
  #kept = 0;
  /** Those closed last come last. */
  readonly #documents = new Map<string, LiveDocument>();
  /** Every session that can still have edits to deliver. */
  readonly #sessions = new Set<CollabSession>();
  readonly #options: DocumentSessionsOptions;

  constructor(options: DocumentSessionsOptions) {
    this.#options = options;
  }

  /** The session that `open` would go on with, if there is one. */
  find(nodeId: string, canWrite: boolean) {
    const known = this.#documents.get(nodeId);
    // The edits of someone who could no longer write must not come back.
    return known?.canWrite === canWrite && !known.session.status.state.revoked
      ? known.session
      : undefined;
  }

  open(nodeId: string, canWrite: boolean) {
    let session = this.find(nodeId, canWrite);
    if (!session) {
      const outdated = this.#documents.get(nodeId);
      session = this.#options.connect(nodeId);
      this.#sessions.add(session);
      session.status.subscribe(() => this.#trim());
      this.#documents.set(nodeId, { nodeId, session, canWrite, shown: true });
      if (outdated) void this.#close(outdated);
    }
    this.#documents.get(nodeId)!.shown = true;
    return session;
  }

  /** The file's editor has closed. */
  release(nodeId: string) {
    const known = this.#documents.get(nodeId);
    if (!known) return;
    known.shown = false;
    known.session.awareness.setLocalStateField("cursor", null);
    this.#documents.delete(nodeId);
    this.#documents.set(nodeId, known);
    // React closes one editor before it opens the next, which can need this one.
    queueMicrotask(() => this.#trim());
  }

  keep(count: number) {
    this.#kept = count;
    queueMicrotask(() => this.#trim());
  }

  /** Resolves once the server has stored every edit made here so far. */
  async flush() {
    await Promise.all([...this.#sessions].map((session) => session.flush()));
  }

  #trim() {
    const closed = [...this.#documents.values()].filter(({ shown }) => !shown);
    const extra = closed.length - this.#kept;
    for (const [index, document] of closed.entries())
      if (index < extra || document.session.status.state.revoked) {
        this.#documents.delete(document.nodeId);
        void this.#close(document);
      }
  }

  async #close({ nodeId, session }: LiveDocument) {
    await session.close();
    this.#sessions.delete(session);
    if (!this.#documents.has(nodeId)) this.#options.onClose(nodeId);
  }
}
