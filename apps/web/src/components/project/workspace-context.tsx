import { revalidate } from "@solidjs/router";
import { registerShortcut } from "@ui-sdk/core/shortcuts";
import {
  createContext,
  createMemo,
  createSignal,
  onSettled,
  useContext,
  type ParentProps,
} from "solid-js";
import * as v from "valibot";

import {
  createDockController,
  type DockController,
} from "#/components/project/dock";
import type { SourceReveal } from "#/components/project/source-editor";
import { CollaborationConnection } from "#/features/collaboration/connection";
import { CollaborativeDocuments } from "#/features/collaboration/documents";
import { requestCompilation } from "#/features/compile/compile-project";
import { toToolchainDiagnostic } from "#/features/compile/diagnostics";
import { ProjectBuildEvents } from "#/features/compile/project-build-events";
import { buildFileUrl, isCurrentBuild } from "#/features/compile/shared-pdf";
import type { FileDiagnostic } from "#/features/editor/latex/analysis/analysis";
import {
  syncTexArtifact,
  type SyncTexBox,
} from "#/features/editor/latex/synctex";
import {
  createSyncTexClient,
  type SyncTexClient,
} from "#/features/editor/latex/synctex-client";
import { createSyncTexWorker } from "#/features/editor/latex/workers";
import { createProjectPdf } from "#/features/editor/project-pdf";
import {
  loadComments,
  type CommentSelection,
} from "#/features/projects/comments";
import {
  projectDocuments,
  type WorkspaceProject,
} from "#/features/projects/load";
import { projectMainFile } from "#/features/projects/main-file";
import { projectMetadataSchema } from "#/features/projects/metadata";
import { projectPaths } from "#/features/projects/paths";
import { holdAccountSettings } from "#/features/settings/account-settings.browser";
import type { AccountSettingsStore } from "#/features/settings/settings.functions";
import { sourceUrl } from "#/lib/storage/browser";

export type RightPanel = "outline" | "collaboration" | "git" | "project";

export type WorkspaceSession = {
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
};

export type WorkspaceFile = WorkspaceProject["documents"][number];

function toolchainDiagnostics(
  items: Parameters<typeof toToolchainDiagnostic>[0][],
) {
  return items.flatMap((item) => {
    const diagnostic = toToolchainDiagnostic(item);
    return diagnostic ? [diagnostic] : [];
  });
}

function createWorkspaceValue(project: WorkspaceProject) {
  const dock: DockController = createDockController();
  const [selected, setSelected] = createSignal<string>();
  const [reveal, setReveal] = createSignal<{
    id: string;
    target: SourceReveal;
  }>();
  const [status, setStatus] = createSignal("");
  const [building, setBuilding] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [sourceChanged, setSourceChanged] = createSignal(false);
  const [pdfTarget, setPdfTarget] = createSignal<SyncTexBox>();
  const [diagnostics, setDiagnostics] = createSignal<FileDiagnostic[]>([]);
  const [nodes, setNodes] = createSignal(project.nodes);
  const [canWrite, setCanWrite] = createSignal(project.canWrite);
  const [canComment, setCanComment] = createSignal(project.canComment);
  const [leftOpen, setLeftOpen] = createSignal(project.assistantAvailable);
  const [rightPanel, setRightPanel] = createSignal<RightPanel | null>(
    "project",
  );
  const [commentSelection, setCommentSelection] =
    createSignal<CommentSelection>();
  const [session, setSession] = createSignal<WorkspaceSession>();

  const preview = createProjectPdf(
    project.id,
    project.initialBuild,
    building,
    setStatus,
  );

  const paths = createMemo(() => projectPaths(nodes()));
  const files = createMemo(() => projectDocuments(nodes()));
  const filesById = createMemo(
    () =>
      new Map<string, WorkspaceFile>(files().map((item) => [item.id, item])),
  );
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
  let syncTex: SyncTexClient | undefined;
  let build: AbortController | undefined;
  let preferences: AccountSettingsStore | undefined;
  let pendingAutoCompile: ReturnType<typeof setTimeout> | undefined;
  let lastEditAt: number | undefined;

  function filePanel(id: string) {
    const item = filesById().get(id);
    if (!item) return;
    return {
      id,
      title: item.path,
      component: "editor",
      params: { node: { id, name: item.path, kind: item.kind } },
    };
  }

  function openFile(id: string) {
    const panel = filePanel(id);
    if (!panel) return;
    if (dock.getPanel(id)) {
      dock.activatePanel(id);
      return;
    }
    dock.openPanel(panel);
  }

  function dragFile(id: string, event: PointerEvent, el: HTMLElement) {
    const panel = filePanel(id);
    if (panel) dock.startPanelDrag(panel, event, el);
  }

  function openPreview(
    id: string,
    title: string,
    component: "markdown" | "generated",
    path: string,
  ) {
    if (dock.getPanel(id)) {
      dock.activatePanel(id);
      return;
    }
    dock.openPanel({ id, component, title, params: { path } });
  }

  function outputPanel(path: string) {
    return {
      id: `out:${path}`,
      component: "generated",
      title: path,
      params: { path },
    };
  }

  function openOutput(path: string) {
    openPreview(`out:${path}`, path, "generated", path);
  }

  function dragOutput(path: string, event: PointerEvent, el: HTMLElement) {
    dock.startPanelDrag(outputPanel(path), event, el);
  }

  function openSearch() {
    if (dock.getPanel("search")) {
      dock.activatePanel("search");
      return;
    }
    dock.openPanel({ id: "search", component: "search", title: "Search" });
  }

  function previewSource(id: string) {
    const file = filesById().get(id);
    if (file) {
      openPreview(
        `markdown:${id}`,
        `Preview ${file.path}`,
        "markdown",
        file.path,
      );
    }
  }

  function revealFile(id: string, target: SourceReveal) {
    setReveal({ id, target });
    openFile(id);
  }

  function revealSource(path: string, line: number) {
    const entry = [...paths()].find(([, value]) => value === path);
    if (entry) revealFile(entry[0], { kind: "line", line });
  }

  function toggleRightPanel(panel: RightPanel) {
    setRightPanel((current) => (current === panel ? null : panel));
  }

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
          textIds: new Set(
            nextFiles.filter(({ kind }) => kind === "text").map(({ id }) => id),
          ),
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
    if (mainFile() && preferences?.get().compile.onSave) return compile();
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

  async function compile(options: { auto?: boolean } = {}) {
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
          preview.apply({
            type: "compiled",
            pdf: result.pdf,
            build: currentBuild,
          });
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
    if (!url || !syncTex) {
      setStatus("Compile the current sources to find this line in the PDF.");
      return;
    }
    const target = await syncTex.forward(url, paths().values(), path, line);
    if (url !== syncTexUrl()) return;
    setPdfTarget(target ?? undefined);
    if (!target) setStatus("No PDF location was found for this line.");
  }

  async function showInSource(page: number, x: number, y: number) {
    const url = syncTexUrl();
    if (!url || !syncTex) return;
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
    syncTex = createSyncTexClient(createSyncTexWorker);
    connection = new CollaborationConnection(project.id);
    events = new ProjectBuildEvents(connection);
    documents = new CollaborativeDocuments({
      projectId: project.id,
      userId: project.userId,
      connection,
      onChange(_id, _value, local) {
        if (!local) return;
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
      textIds: new Set(
        project.documents
          .filter(({ kind }) => kind === "text")
          .map(({ id }) => id),
      ),
    });

    const account = holdAccountSettings(project.userId);
    preferences = account.account.store;
    const unsubscribePreferences = preferences.subscribe(() => {
      if (pendingAutoCompile) scheduleAutoCompile();
    });

    const shortcuts = [
      registerShortcut("mod+s", () => void save()),
      registerShortcut("mod+shift+b", () => void compile()),
      registerShortcut("mod+shift+a", () => setLeftOpen((open) => !open)),
      registerShortcut("mod+shift+f", () => openSearch()),
      registerShortcut("mod+shift+o", () => toggleRightPanel("outline")),
      registerShortcut("mod+shift+u", () => toggleRightPanel("collaboration")),
      registerShortcut("mod+shift+g", () => toggleRightPanel("git")),
      registerShortcut("mod+shift+e", () => toggleRightPanel("project")),
    ];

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
        rightPanel() === "collaboration" &&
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
      for (const unregister of shortcuts) unregister();
      unsubscribePreferences();
      metadata?.abort();
      unsubscribe();
      build?.abort();
      syncTex?.terminate();
      syncTex = undefined;
      setSession(undefined);
      account.release();
      documents?.destroy();
      events?.close();
      connection?.destroy();
    };
  });

  return {
    project,
    dock,
    session,
    selected,
    setSelected,
    reveal,
    status,
    setStatus,
    building,
    saving,
    nodes,
    files,
    filesById,
    paths,
    mainFile,
    canWrite,
    canComment,
    leftOpen,
    setLeftOpen,
    rightPanel,
    setRightPanel,
    toggleRightPanel,
    commentSelection,
    setCommentSelection,
    diagnostics,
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
    openFile,
    dragFile,
    openOutput,
    dragOutput,
    openSearch,
    previewSource,
    revealFile,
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

export type WorkspaceContextValue = ReturnType<typeof createWorkspaceValue>;

const WorkspaceContext = createContext<WorkspaceContextValue>();

export function WorkspaceProvider(
  props: ParentProps<{ project: WorkspaceProject }>,
) {
  const value = createWorkspaceValue(props.project);
  return <WorkspaceContext value={value}>{props.children}</WorkspaceContext>;
}

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext);
  if (!value) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider.");
  }
  return value;
}
