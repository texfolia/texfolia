import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import * as v from "valibot";

import { CollaborationConnection } from "#/lib/collaboration/connection";
import { ProjectBuildEvents } from "#/lib/compile/project-build-events";
import { weakEtag } from "#/lib/etag";
import {
  type ProjectMetadata,
  projectMetadataHash,
  projectMetadataSchema,
  projectSourcesFingerprint,
} from "#/lib/projects/metadata";
import { newProjectNodePath, projectNodePaths } from "#/lib/projects/paths";
import {
  createProjectNode,
  deleteProjectNode,
  type ProjectDetails,
  type ProjectNode,
  renameProjectNode,
} from "#/lib/projects/project.functions";
import { createNodeSchema } from "#/lib/projects/project.schema";
import { createQueryCollection } from "#/lib/query-collection";
import { decodeSource } from "#/lib/storage";

type MoveListener = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
) => void;
type NewNode = v.InferInput<typeof createNodeSchema>;

export function createProjectFilesStore({
  initial,
  projectId,
  initialSourceVersions,
  commentsVersion,
  gitVersion,
  opened,
}: {
  initial: ProjectNode[];
  projectId: string;
  initialSourceVersions: ProjectDetails["sourceVersions"];
  commentsVersion?: string;
  gitVersion?: string;
  /**
   * What opening the project read: the metadata's entity tag and the
   * version of its metadata events. With them the workspace makes no metadata
   * request on open, only after a newer event.
   */
  opened?: {
    etag: string;
    eventsVersion: number | undefined;
    canWrite: boolean;
    canComment: boolean;
  };
}) {
  const sourceVersions = { ...initialSourceVersions };
  const createdTextSources = new Map<string, string>();
  let mutation = 0;
  // The last response applied, while no local write has followed it. A pushed
  // save rehashes its entity tag, which resolves a moment later.
  let applied: {
    etag: string | Promise<string>;
    mutation: number;
    metadata: ProjectMetadata;
  } | null = opened
    ? {
        etag: opened.etag,
        mutation,
        metadata: {
          nodes: initial,
          sourceVersions: { ...initialSourceVersions },
          canWrite: opened.canWrite,
          canComment: opened.canComment,
          commentsVersion,
          gitVersion,
        },
      }
    : null;
  let refreshQueue = Promise.resolve();
  let knownNodeIds = new Set(initial.map((node) => node.id));
  let status: {
    canWrite: boolean | undefined;
    error: string;
    deleted: ReadonlySet<string>;
    commentsVersion: string | undefined;
    gitVersion: string | undefined;
    sourcesVersion: string;
  } = {
    canWrite: opened?.canWrite,
    error: "",
    deleted: new Set(),
    commentsVersion,
    gitVersion,
    sourcesVersion: projectSourcesFingerprint({
      nodes: initial,
      sourceVersions,
    }),
  };
  const listeners = new Set<() => void>();
  const moveListeners = new Set<MoveListener>();
  const refreshListeners = new Set<() => void>();
  function setStatus(next: typeof status) {
    if (
      next.canWrite === status.canWrite &&
      next.error === status.error &&
      next.deleted === status.deleted &&
      next.commentsVersion === status.commentsVersion &&
      next.gitVersion === status.gitVersion &&
      next.sourcesVersion === status.sourcesVersion
    )
      return;
    status = next;
    for (const listener of listeners) listener();
  }
  function markDeleted(ids: Iterable<string>) {
    const deleted = new Set(status.deleted);
    for (const id of ids) deleted.add(id);
    if (deleted.size !== status.deleted.size) setStatus({ ...status, deleted });
  }
  const pending = new Set<Promise<unknown>>();
  async function write<T>(operation: () => Promise<T>) {
    mutation++;
    const promise = operation();
    pending.add(promise);
    try {
      return await promise;
    } finally {
      pending.delete(promise);
      mutation++;
    }
  }
  let latestNodes = initial;
  const { collection: nodes } = createQueryCollection<ProjectNode>({
    queryKey: ["project-nodes", projectId],
    initialData: initial,
    queryFn: () => latestNodes,
    getKey: (row) => row.id,
    onInsert: async ({ transaction, collection }) => {
      for (const item of transaction.mutations) {
        const row = item.modified;
        const created = await write(async () => {
          const input = v.parse(createNodeSchema, row);
          knownNodeIds.add(row.id);
          const serverNode = await createProjectNode({ data: input });
          if (serverNode.kind !== "folder")
            sourceVersions[serverNode.id] = serverNode.sourceVersion;
          if (input.kind === "text")
            createdTextSources.set(
              serverNode.id,
              input.content === undefined
                ? ""
                : new TextDecoder().decode(decodeSource(input.content)),
            );
          const nextNode: ProjectNode = {
            id: serverNode.id,
            projectId: serverNode.projectId,
            parentId: serverNode.parentId,
            name: serverNode.name,
            kind: serverNode.kind,
          };
          const nextNodes = [
            ...nodes.toArray.filter((node) => node.id !== nextNode.id),
            nextNode,
          ];
          latestNodes = nextNodes;
          setStatus({
            ...status,
            sourcesVersion: projectSourcesFingerprint({
              nodes: nextNodes,
              sourceVersions,
            }),
          });
          return nextNode;
        });
        await collection.utils.writeInsert(created);
      }
    },
    onUpdate: async ({ transaction, collection }) => {
      for (const item of transaction.mutations) {
        const modified = item.modified;
        await write(async () => {
          await renameProjectNode({
            data: {
              projectId,
              nodeId: modified.id,
              name: modified.name,
              parentId: modified.parentId ?? "",
            },
          });
          const nextNodes = nodes.toArray.map((node) =>
            node.id === modified.id ? modified : node,
          );
          latestNodes = nextNodes;
          setStatus({
            ...status,
            sourcesVersion: projectSourcesFingerprint({
              nodes: nextNodes,
              sourceVersions,
            }),
          });
        });
        await collection.utils.writeUpdate(modified);
      }
    },
    onDelete: async ({ transaction, collection }) => {
      for (const item of transaction.mutations) {
        const row = item.original;
        await write(async () => {
          await deleteProjectNode({ data: { projectId, nodeId: row.id } });
          delete sourceVersions[row.id];
          markDeleted([row.id]);
          const nextNodes = nodes.toArray.filter((node) => node.id !== row.id);
          latestNodes = nextNodes;
          setStatus({
            ...status,
            sourcesVersion: projectSourcesFingerprint({
              nodes: nextNodes,
              sourceVersions,
            }),
          });
        });
        await collection.utils.writeDelete(item.key);
      }
    },
  });

  type SourceVersion = (typeof sourceVersions)[string];
  return {
    projectId,
    nodes,
    /** The metadata events version opening read, when it could. */
    openedEventsVersion: opened?.eventsVersion,
    sourceVersions: sourceVersions as Readonly<typeof sourceVersions>,
    /** Copies the known versions so a long operation reads a consistent set. */
    snapshotSourceVersions: () => ({ ...sourceVersions }),
    /**
     * Records a version the server acknowledged. An acknowledgement that
     * arrives out of order is ignored so it cannot roll the version back.
     */
    recordSourceVersion(id: string, version: SourceVersion) {
      const previous = sourceVersions[id];
      if (previous && previous.updatedAt > version.updatedAt) return false;
      sourceVersions[id] = {
        objectKey: version.objectKey,
        updatedAt: version.updatedAt,
      };
      if (previous?.objectKey !== version.objectKey)
        setStatus({
          ...status,
          sourcesVersion: projectSourcesFingerprint({
            nodes: nodes.toArray,
            sourceVersions,
          }),
        });
      return true;
    },
    /**
     * Applies a single-file save notification pushed over the project socket.
     * Returns true when handled in memory without needing a `/metadata` fetch.
     */
    applySourceVersion(id: string, version: SourceVersion) {
      if (!knownNodeIds.has(id)) return false;
      const previous = sourceVersions[id];
      if (
        previous &&
        previous.objectKey === version.objectKey &&
        previous.updatedAt === version.updatedAt
      )
        return true;
      if (previous && previous.updatedAt > version.updatedAt) return true;
      sourceVersions[id] = {
        objectKey: version.objectKey,
        updatedAt: version.updatedAt,
      };
      // The server's metadata now differs from the last response by this
      // version, so the next refresh can still be answered with a 304.
      if (applied) {
        const metadata = {
          ...applied.metadata,
          sourceVersions: {
            ...applied.metadata.sourceVersions,
            [id]: {
              objectKey: version.objectKey,
              updatedAt: version.updatedAt,
            },
          },
        };
        applied = {
          ...applied,
          metadata,
          etag: projectMetadataHash(metadata).then(weakEtag),
        };
      }
      if (previous?.objectKey !== version.objectKey)
        setStatus({
          ...status,
          sourcesVersion: projectSourcesFingerprint({
            nodes: nodes.toArray,
            sourceVersions,
          }),
        });
      for (const listener of refreshListeners) listener();
      return true;
    },
    createdTextSources,
    getStatus: () => status,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Calls `listener` after each refresh, when versions may have changed. */
    onRefresh: (listener: () => void) => {
      refreshListeners.add(listener);
      return () => {
        refreshListeners.delete(listener);
      };
    },
    refresh(signal?: AbortSignal): Promise<ProjectMetadata> {
      const run = async () => {
        // A response begun before an acknowledged local write must not undo it.
        for (;;) {
          await Promise.allSettled(pending);
          signal?.throwIfAborted();
          const started = mutation;
          const versionsAtStart = { ...sourceVersions };
          // Local writes may have changed what the last response left here.
          const known = applied?.mutation === started ? applied : null;
          const knownEtag = known && (await known.etag);
          const response = await fetch(`/api/projects/${projectId}/metadata`, {
            cache: "no-store",
            headers: knownEtag ? { "If-None-Match": knownEtag } : {},
            signal: signal
              ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
              : AbortSignal.timeout(10_000),
          });
          if (known && response.status === 304) {
            signal?.throwIfAborted();
            if (started !== mutation || pending.size) continue;
            for (const listener of refreshListeners) listener();
            return known.metadata;
          }
          if (!response.ok) {
            applied = null;
            const denied = response.status === 401 || response.status === 404;
            const error = denied
              ? "Project access is no longer available. Local drafts are kept in this browser."
              : "Could not synchronize project files. Try again when connected.";
            if (denied) setStatus({ ...status, canWrite: false, error });
            throw new Error(error);
          }
          const metadata = v.parse(
            projectMetadataSchema,
            await response.json(),
          );
          signal?.throwIfAborted();
          if (started !== mutation || pending.size) continue;
          const ids = new Set(metadata.nodes.map((node) => node.id));
          markDeleted([...knownNodeIds].filter((id) => !ids.has(id)));
          knownNodeIds = ids;
          for (const id of Object.keys(sourceVersions))
            if (!ids.has(id)) delete sourceVersions[id];
          for (const [id, version] of Object.entries(metadata.sourceVersions))
            if (sourceVersions[id] === versionsAtStart[id])
              sourceVersions[id] = version;
          latestNodes = metadata.nodes;
          await nodes.utils.refetch();
          setStatus({
            ...status,
            canWrite: metadata.canWrite,
            error: "",
            commentsVersion: metadata.commentsVersion,
            gitVersion: metadata.gitVersion,
            sourcesVersion: projectSourcesFingerprint({
              nodes: metadata.nodes,
              sourceVersions,
            }),
          });
          const etag = response.headers.get("ETag");
          applied = etag ? { etag, mutation: started, metadata } : null;
          for (const listener of refreshListeners) listener();
          return metadata;
        }
      };
      const next = refreshQueue.then(run);
      refreshQueue = next.then(
        () => {},
        () => {},
      );
      return next;
    },
    /**
     * Renames or moves a node. `onMoved` hears the paths before and after,
     * once the server has the change, in this browser only.
     */
    async rename(nodeId: string, name: string, parentId: string) {
      const before = projectNodePaths(nodes.toArray);
      await nodes
        .update(nodeId, (draft) => {
          draft.name = name;
          draft.parentId = parentId;
        })
        .when("settled");
      const after = projectNodePaths(nodes.toArray);
      for (const listener of moveListeners) listener(before, after);
    },
    onMoved(listener: MoveListener) {
      moveListeners.add(listener);
      return () => {
        moveListeners.delete(listener);
      };
    },
    async create(
      input: Pick<NewNode, "parentId" | "name" | "kind" | "content">,
    ) {
      const row = v.parse(createNodeSchema, {
        ...input,
        id: crypto.randomUUID(),
        projectId,
      });
      newProjectNodePath(nodes.toArray, row.parentId, row.name);
      await nodes.insert(row).when("settled");
      return row;
    },
  };
}

const ProjectFilesContext = createContext<ReturnType<
  typeof createProjectFilesStore
> | null>(null);
// `undefined` means no provider; `null` means the provider is mounting.
const ProjectBuildEventsContext = createContext<
  ProjectBuildEvents | null | undefined
>(undefined);
const CollaborationConnectionContext =
  createContext<CollaborationConnection | null>(null);

export function ProjectFilesProvider({
  store,
  children,
}: {
  store: ReturnType<typeof createProjectFilesStore>;
  children: ReactNode;
}) {
  // The tab's one socket to the project: documents, presence and events.
  const [connection] = useState(
    () => new CollaborationConnection(store.projectId),
  );
  useEffect(() => () => connection.destroy(), [connection]);
  const [events, setEvents] = useState<ProjectBuildEvents | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const live = new ProjectBuildEvents(connection);
    setEvents(live);
    let refreshing = false;
    let pendingRefresh = false;
    let dirtyWhileHidden = false;
    // Events up to the version opening read are already in the metadata.
    let seenVersion: number | null = store.openedEventsVersion ?? null;
    let wasHidden = document.visibilityState === "hidden";

    const refresh = async (force = false) => {
      if (controller.signal.aborted) return;
      if (!force && document.visibilityState === "hidden") {
        dirtyWhileHidden = true;
        return;
      }
      if (refreshing) {
        pendingRefresh = true;
        return;
      }
      refreshing = true;
      dirtyWhileHidden = false;
      try {
        await store.refresh(controller.signal);
      } catch {
        // Offline sessions retain their metadata and Yjs recovery cache.
      } finally {
        refreshing = false;
        if (
          pendingRefresh &&
          !controller.signal.aborted &&
          (force || document.visibilityState !== "hidden")
        ) {
          pendingRefresh = false;
          void refresh(force);
        }
      }
    };

    const unsubscribe = live.subscribe((event) => {
      if (event.kind === "metadata") {
        if (seenVersion === null) {
          seenVersion = event.version;
          return;
        }
        if (event.version > seenVersion) {
          seenVersion = event.version;
          if (
            event.source &&
            store.applySourceVersion(event.source.nodeId, event.source)
          )
            return;
          void refresh();
        }
        return;
      }
      if (event.kind === "reconnected") {
        void refresh();
        return;
      }
      if (event.kind === "access-revoked") void refresh(true);
    });

    const onOnline = () => void refresh();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        wasHidden = true;
        return;
      }
      if (wasHidden || dirtyWhileHidden) {
        wasHidden = false;
        void refresh();
      }
    };

    // Without the version opening read, fetch now: that establishes the ETag
    // and catches changes between route load and WebSocket connect. With it,
    // the first event shows whether anything changed. Later updates arrive
    // via push.
    if (store.openedEventsVersion === undefined) void refresh();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      unsubscribe();
      live.close();
      setEvents(null);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [store, connection]);
  return (
    <ProjectFilesContext value={store}>
      <CollaborationConnectionContext value={connection}>
        <ProjectBuildEventsContext value={events}>
          {children}
        </ProjectBuildEventsContext>
      </CollaborationConnectionContext>
    </ProjectFilesContext>
  );
}

/** The project's collaboration socket, shared by everything in the tab. */
export function useCollaborationConnection() {
  const connection = useContext(CollaborationConnectionContext);
  if (!connection) throw new Error("Missing project files provider");
  return connection;
}

export function useProjectFiles() {
  const store = useContext(ProjectFilesContext);
  if (!store) throw new Error("Missing project files provider");
  return store;
}

export function useProjectBuildEvents() {
  return useContext(ProjectBuildEventsContext);
}
