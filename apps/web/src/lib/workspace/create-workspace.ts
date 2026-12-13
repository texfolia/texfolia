import { revalidate } from "@solidjs/router";
import { createMemo, createSignal, onSettled } from "solid-js";
import * as v from "valibot";

import type { SourceReveal } from "#/components/editor/source-editor";
import { CollaborationConnection } from "#/lib/collaboration/connection";
import { CollaborativeDocuments } from "#/lib/collaboration/documents";
import { scratchpadId } from "#/lib/collaboration/protocol";
import { requestCompilation } from "#/lib/compile/compile-project";
import { toToolchainDiagnostic } from "#/lib/compile/diagnostics";
import { ProjectBuildEvents } from "#/lib/compile/project-build-events";
import { buildFileUrl, isCurrentBuild } from "#/lib/compile/shared-pdf";
import type { FileDiagnostic } from "#/lib/editor/latex/analysis/analysis";
import { syncTexArtifact, type SyncTexBox } from "#/lib/editor/latex/synctex";
import { createSyncTexClient } from "#/lib/editor/latex/synctex-client";
import { createSyncTexWorker } from "#/lib/editor/latex/workers";
import { createProjectPdf } from "#/lib/editor/project-pdf";
import { loadComments, type CommentSelection } from "#/lib/projects/comments";
import {
  projectDocuments,
  type WorkspaceProject,
} from "#/lib/projects/load";
import { projectMainFile } from "#/lib/projects/main-file";
import { projectMetadataSchema } from "#/lib/projects/metadata";
import { projectPaths } from "#/lib/projects/paths";
import { holdAccountSettings } from "#/lib/settings/account-settings.browser";
import type { AccountSettingsStore } from "#/lib/settings/settings.functions";
import { sourceUrl } from "#/lib/storage/browser";

export type WorkspaceSession = {
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
};

export type WorkspaceDockActions = {
  open: (id: string) => void;
  openOutput: (path: string) => void;
  previewSource: (id: string) => void;
  reveal: (id: string, target: SourceReveal) => void;
};

function toolchainDiagnostics(
  items: Parameters<typeof toToolchainDiagnostic>[0][],
) {
  return items.flatMap((item) => {
    const diagnostic = toToolchainDiagnostic(item);
    return diagnostic ? [diagnostic] : [];
  });
}

export function createWorkspace(project: WorkspaceProject) {
  const [selected, setSelected] = createSignal<string>();
  const [status, setStatus] = createSignal("");
  const [building, setBuilding] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [sourceChanged, setSourceChanged] = createSignal(false);
  const [pdfTarget, setPdfTarget] = createSignal<SyncTexBox>();
  const [diagnostics, setDiagnostics] = createSignal<FileDiagnostic[]>([]);
  const [nodes, setNodes] = createSignal(project.nodes);
  const [canWrite, setCanWrite] = createSignal(project.canWrite);
  const [canComment, setCanComment] = createSignal(project.canComment);
  const [commentsOpen, setCommentsOpen] = createSignal(false);
  const [commentSelection, setCommentSelection] =
    createSignal<CommentSelection>();
  const [session, setSession] = createSignal<WorkspaceSession>();

  const preview = createProjectPdf(
    project.id,
    project.initialBuild,
    building,
    setStatus,
  );
  const syncTex = createSyncTexClient(createSyncTexWorker);

  const paths = createMemo(() => projectPaths(nodes()));
  const files = createMemo(() => projectDocuments(nodes()));
  const mainFile = createMemo(() =>
    projectMainFile(paths(), project.configuredMainFile),
  );
  const syncTexUrl = createMemo(() => {
    if (sourceChanged() || preview.build()?.stale) return;
    const file = syncTexArtifact({
      build: preview.build(),
      pdfBuildId: preview.buildId(),
    });
    return file ? buildFileUrl(project.id, file) : undefined;
  });

  let metadata: AbortController | undefined;
  let metadataTag: string | null = null;
  let refreshQueue = Promise.resolve();
  let connection: CollaborationConnection | undefined;
  let documents: CollaborativeDocuments | undefined;
  let events: ProjectBuildEvents | undefined;
  let dock: WorkspaceDockActions | undefined;
  let build: AbortController | undefined;
  let preferences: AccountSettingsStore | undefined;
  let pendingAutoCompile: ReturnType<typeof setTimeout> | undefined;
  let lastEditAt: number | undefined;

  function scheduleAutoCompile() {
    clearTimeout(pendingAutoCompile);
    pendingAutoCompile = undefined;
    const delay = preferences?.get().compile.afterIdle ?? 0;
    if (!delay || !canWrite() || !mainFile()) return;
    pendingAutoCompile = setTimeout(() => {
      pendingAutoCompile = undefined;
      if (building() || saving()) scheduleAutoCompile();
      else void compile({ auto: true });
    }, delay * 1000);
  }

  function refreshFiles() {
    const signal = metadata?.signal;
    refreshQueue = refreshQueue.then(async () => {
      if (!signal || signal.aborted) return;
      try {
        const response = await fetch(`/api/projects/${project.id}/metadata`, {
          headers: metadataTag ? { "If-None-Match": metadataTag } : {},
          signal,
        });
        if (response.status === 304 || signal.aborted) return;
        if (response.status === 401 || response.status === 404) {
          setCanWrite(false);
          setCanComment(false);
          documents?.update({
            textIds: new Set(),
            deleted: new Set(),
            canWrite: false,
          });
          return;
        }
        if (!response.ok) throw new Error("Project files are unavailable.");
        const data = v.parse(projectMetadataSchema, await response.json());
        if (signal.aborted) return;
        metadataTag = response.headers.get("ETag");
        const nextFiles = projectDocuments(data.nodes);
        const currentIds = new Set(data.nodes.map(({ id }) => id));
        const deleted = new Set(
          nodes()
            .filter(({ id }) => !currentIds.has(id))
            .map(({ id }) => id),
        );
        setNodes(data.nodes);
        setCanWrite(data.canWrite);
        setCanComment(data.canComment ?? false);
        documents?.update({
          canWrite: data.canWrite,
          deleted,
          textIds: new Set([
            scratchpadId,
            ...nextFiles
              .filter(({ kind }) => kind === "text")
              .map(({ id }) => id),
          ]),
        });
      } catch {
        if (!signal.aborted) setStatus("Could not refresh project files.");
      }
    });
    return refreshQueue;
  }

  async function saveSources() {
    if (!documents) return;
    documents.flush();
    const current = await documents.synchronize();
    await Promise.all(
      [...current.values()]
        .filter((file) => file.hasPendingEdits())
        .map((file) => file.save()),
    );
  }

  async function save() {
    if (!canWrite() || !documents || saving() || building()) return;
    const id = selected();
    if (id !== scratchpadId && mainFile() && preferences?.get().compile.onSave)
      return compile();
    setSaving(true);
    try {
      await saveSources();
      setStatus("Changes saved.");
    } catch {
      setStatus("Could not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function compile(options: { auto?: boolean; clean?: boolean } = {}) {
    const path = mainFile()?.path;
    const socket = connection;
    if (!canWrite() || !path || !socket || !documents || !events || building())
      return;
    clearTimeout(pendingAutoCompile);
    pendingAutoCompile = undefined;
    const controller = new AbortController();
    build = controller;
    setBuilding(true);
    setStatus("Compiling…");
    try {
      documents.flush();
      const startedAfterEdit = lastEditAt;
      const result = await requestCompilation({
        projectId: project.id,
        events,
        mainFile: path,
        lastEditAt,
        fast: preferences?.get().compile.fastPreview,
        ...options,
        signal: controller.signal,
        submit: (message) => socket.compile(message, controller.signal),
        onPreview: ({ pdf, jobId: id, revision }) => {
          const currentBuild = { id, revision };
          if (
            isCurrentBuild(preview.build(), currentBuild) ||
            !preview.build()?.current
          ) {
            preview.apply({ type: "preview", pdf, build: currentBuild });
          }
        },
      });
      setDiagnostics(toolchainDiagnostics(result.diagnostics));
      if ("error" in result) {
        setStatus(result.error);
      } else {
        const currentBuild = { id: result.jobId, revision: result.revision };
        if (
          isCurrentBuild(preview.build(), currentBuild) ||
          !preview.build()?.current
        ) {
          preview.apply({ type: "compiled", pdf: result.pdf, build: currentBuild });
          if (lastEditAt === startedAfterEdit) {
            setSourceChanged(false);
            setPdfTarget(undefined);
          }
        }
        setStatus("Compilation complete.");
      }
    } catch {
      if (!controller.signal.aborted)
        setStatus("Could not compile. Try again.");
    } finally {
      if (!controller.signal.aborted) setBuilding(false);
    }
  }

  async function showInPdf(path: string, line: number) {
    const url = syncTexUrl();
    if (!url) {
      setStatus("Compile the current sources to find this line in the PDF.");
      return;
    }
    const target = await syncTex.forward(url, paths().values(), path, line);
    if (url !== syncTexUrl()) return;
    setPdfTarget(target ?? undefined);
    if (!target) setStatus("No PDF location was found for this line.");
  }

  function revealSource(path: string, line: number) {
    const entry = [...paths()].find(([, value]) => value === path);
    if (entry) dock?.reveal(entry[0], { kind: "line", line });
  }

  async function showInSource(page: number, x: number, y: number) {
    const url = syncTexUrl();
    if (!url) return;
    const target = await syncTex.inverse(url, paths().values(), page, x, y);
    if (url !== syncTexUrl() || !target) return;
    revealSource(target.path, target.line);
  }

  async function searchSources(signal: AbortSignal) {
    const textFiles = files().filter((file) => file.kind === "text");
    const sources: { path: string; text: string }[] = [];
    for (let i = 0; i < textFiles.length; i += 6) {
      signal.throwIfAborted();
      sources.push(
        ...(await Promise.all(
          textFiles.slice(i, i + 6).map(async ({ id, path }) => {
            const file = documents?.get(id);
            if (file?.getStatus().ready)
              return { path, text: file.text.toString() };
            const response = await fetch(sourceUrl(project.id, id), { signal });
            if (!response.ok) throw new Error(`Could not read ${path}.`);
            return { path, text: await response.text() };
          }),
        )),
      );
    }
    return sources;
  }

  onSettled(() => {
    connection = new CollaborationConnection(project.id);
    events = new ProjectBuildEvents(connection);
    documents = new CollaborativeDocuments({
      projectId: project.id,
      userId: project.userId,
      connection,
      onChange(id, _value, local) {
        if (!local || id === scratchpadId) return;
        lastEditAt = performance.now();
        setSourceChanged(true);
        setPdfTarget(undefined);
        scheduleAutoCompile();
      },
      onSaved: () => {},
      onClose: () => {},
      onDocuments: () => {},
    });
    documents.update({
      canWrite: project.canWrite,
      deleted: new Set(),
      textIds: new Set([
        scratchpadId,
        ...project.documents
          .filter(({ kind }) => kind === "text")
          .map(({ id }) => id),
      ]),
    });

    const account = holdAccountSettings(project.userId);
    preferences = account.account.store;
    const unsubscribePreferences = preferences.subscribe(() => {
      if (pendingAutoCompile) scheduleAutoCompile();
    });

    const shortcut = (event: KeyboardEvent) => {
      const modifier = /Mac|iPhone|iPad/.test(navigator.platform)
        ? event.metaKey
        : event.ctrlKey;
      if (!modifier || event.altKey || event.repeat) return;
      if (
        event.target instanceof Element &&
        event.target.closest("[role=dialog], [role=alertdialog]")
      )
        return;
      const key = event.key.toLowerCase();
      if (key === "s" && !event.shiftKey) {
        event.preventDefault();
        void save();
      } else if (key === "b" && event.shiftKey) {
        event.preventDefault();
        void compile();
      }
    };
    window.addEventListener("keydown", shortcut);

    setSession({ documents, preferences: account.account.store });

    metadata = new AbortController();
    const unsubscribe = events.subscribe((event) => {
      if (event.kind === "snapshot") {
        preview.setBuild(event.snapshot);
        setDiagnostics(
          toolchainDiagnostics(event.snapshot.current?.diagnostics ?? []),
        );
      }
      if (
        commentsOpen() &&
        (event.kind === "comment" || event.kind === "reconnected")
      ) {
        revalidate(loadComments.keyFor(project.id));
      }
      if (
        (event.kind === "metadata" && !event.source) ||
        event.kind === "reconnected" ||
        event.kind === "access-revoked"
      )
        void refreshFiles();
    });

    return () => {
      clearTimeout(pendingAutoCompile);
      window.removeEventListener("keydown", shortcut);
      unsubscribePreferences();
      metadata?.abort();
      unsubscribe();
      build?.abort();
      syncTex.terminate();
      setSession(undefined);
      account.release();
      documents?.destroy();
      events?.close();
      connection?.destroy();
    };
  });

  return {
    project,
    session,
    selected,
    setSelected,
    status,
    setStatus,
    building,
    saving,
    nodes,
    files,
    paths,
    mainFile,
    canWrite,
    canComment,
    commentsOpen,
    setCommentsOpen,
    commentSelection,
    setCommentSelection,
    preview,
    pdfTarget,
    syncTexUrl,
    problemsForPath: (path: string) =>
      diagnostics().filter((diagnostic) => diagnostic.path === path),
    outputUrl: (path: string) => {
      const file = preview
        .build()
        ?.artifacts?.files.find((output) => output.path === path);
      return file ? buildFileUrl(project.id, file) : undefined;
    },
    bindDock(actions: WorkspaceDockActions | undefined) {
      dock = actions;
    },
    openFile: (id: string) => dock?.open(id),
    openOutput: (path: string) => dock?.openOutput(path),
    previewSource: (id: string) => dock?.previewSource(id),
    revealFile: (id: string, target: SourceReveal) => dock?.reveal(id, target),
    revealSource,
    showInPdf,
    showInSource,
    refreshFiles,
    searchSources,
    saveSources,
    save,
    compile,
  };
}

export type WorkspaceController = ReturnType<typeof createWorkspace>;
