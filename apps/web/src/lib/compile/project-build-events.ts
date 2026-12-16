import * as v from "valibot";

import {
  type BuildSnapshot,
  buildSnapshotSchema,
} from "~/lib/builds/build-schema";
import type { CollaborationConnection } from "~/lib/collaboration/connection";

import { decodePdfFrame, type PushedPdf } from "./pdf-frame";

const metadataSourceSchema = v.object({
  nodeId: v.pipe(v.string(), v.minLength(1)),
  objectKey: v.nullable(v.string()),
  updatedAt: v.number(),
});

const metadataEventSchema = v.object({
  type: v.literal("metadata"),
  version: v.pipe(v.number(), v.integer(), v.minValue(0)),
  source: v.optional(metadataSourceSchema),
});

const reviewEventSchema = v.object({
  type: v.literal("review"),
  nodeId: v.optional(v.pipe(v.string(), v.minLength(1))),
});

export type MetadataSourceUpdate = v.InferOutput<typeof metadataSourceSchema>;

export type BuildEvent =
  | { kind: "snapshot"; snapshot: BuildSnapshot }
  /** A small finished PDF, sent just before the snapshot that names it. */
  | { kind: "pdf"; pdf: PushedPdf }
  | { kind: "metadata"; version: number; source?: MetadataSourceUpdate }
  | { kind: "review"; nodeId?: string }
  | { kind: "reconnected" }
  | { kind: "access-revoked" }
  | { kind: "disconnected" };

const buildEventSchema = v.object({
  type: v.literal("build"),
  snapshot: buildSnapshotSchema,
});

/** Where the events come from: the project's collaboration connection. */
export type ProjectEventSource = Pick<CollaborationConnection, "listen">;

// Follows a project's builds and changes to its files, on the
// project's collaboration socket. The room sends the current build snapshot
// and metadata version whenever the socket opens.
export class ProjectBuildEvents {
  private closed = false;
  private listeners = new Set<(event: BuildEvent) => void>();
  private snapshot: BuildSnapshot | null = null;
  private metadataVersion: number | null = null;
  private hasConnected = false;
  private disconnected = false;
  private stop: () => void;

  constructor(
    source: ProjectEventSource,
    private onSnapshot?: (snapshot: BuildSnapshot) => void,
  ) {
    this.stop = source.listen({
      onOpen: () => {
        if (this.closed) return;
        const reconnected = this.hasConnected && this.disconnected;
        this.hasConnected = true;
        this.disconnected = false;
        if (reconnected) this.emit({ kind: "reconnected" });
      },
      onEvent: (data) => {
        if (!this.closed) this.receive(data);
      },
      onDisconnect: (revoked) => {
        if (this.closed) return;
        if (revoked) this.emit({ kind: "access-revoked" });
        if (this.disconnected) return;
        this.disconnected = true;
        this.emit({ kind: "disconnected" });
      },
    });
  }

  private emit(event: BuildEvent) {
    for (const listener of this.listeners) listener(event);
  }

  private receive(data: string | ArrayBuffer) {
    if (data instanceof ArrayBuffer) {
      const pdf = decodePdfFrame(data);
      if (pdf) this.emit({ kind: "pdf", pdf });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    const metadata = v.safeParse(metadataEventSchema, parsed);
    if (metadata.success) {
      if (
        this.metadataVersion !== null &&
        metadata.output.version <= this.metadataVersion
      )
        return;
      this.metadataVersion = metadata.output.version;
      this.emit({
        kind: "metadata",
        version: metadata.output.version,
        ...(metadata.output.source ? { source: metadata.output.source } : {}),
      });
      return;
    }
    const review = v.safeParse(reviewEventSchema, parsed);
    if (review.success) {
      this.emit({
        kind: "review",
        ...(review.output.nodeId ? { nodeId: review.output.nodeId } : {}),
      });
      return;
    }
    const result = v.safeParse(buildEventSchema, parsed);
    if (!result.success) return;
    const { snapshot } = result.output;
    const previous = this.snapshot;
    if (previous && snapshot.revision < previous.revision) return;
    if (
      previous?.current &&
      snapshot.current?.id === previous.current.id &&
      (snapshot.current.revision < previous.current.revision ||
        (["queued", "running"].includes(snapshot.current.status) &&
          ["succeeded", "failed"].includes(previous.current.status)))
    )
      return;
    this.snapshot = snapshot;
    this.onSnapshot?.(snapshot);
    this.emit({ kind: "snapshot", snapshot });
  }

  subscribe(listener: (event: BuildEvent) => void) {
    this.listeners.add(listener);
    if (this.snapshot) listener({ kind: "snapshot", snapshot: this.snapshot });
    if (this.metadataVersion !== null)
      listener({ kind: "metadata", version: this.metadataVersion });
    if (this.disconnected) listener({ kind: "disconnected" });
    return () => this.listeners.delete(listener);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.stop();
    this.listeners.clear();
  }
}
