import type { EditorView } from "@codemirror/view";
import { createHotkeys } from "@tanstack/solid-hotkeys";
import {
  createContext,
  createMemo,
  createSignal,
  createStore,
  onSettled,
  useContext,
  type ParentProps,
} from "solid-js";
import * as v from "valibot";

import type { SourceReveal } from "~/components/project/source-editor";
import { projectDocuments, type MemberProject } from "~/data/projects/load";
import { CollaborationConnection } from "~/lib/collaboration/connection";
import { CollaborativeDocuments } from "~/lib/collaboration/documents";
import { requestCompilation } from "~/lib/compile/compile-project";
import { ProjectBuildEvents } from "~/lib/compile/project-build-events";
import { buildFileUrl, isCurrentBuild } from "~/lib/compile/shared-pdf";
import { fileProfile } from "~/lib/editor/file-profile";
import { formatOnSave } from "~/lib/editor/latex/format";
import { syncTexArtifact, type SyncTexBox } from "~/lib/editor/latex/synctex";
import {
  createSyncTexClient,
  type SyncTexClient,
} from "~/lib/editor/latex/synctex-client";
import { createSyncTexWorker } from "~/lib/editor/latex/workers";
import { createProjectPdf } from "~/lib/editor/project-pdf";
import { createProjectSources } from "~/lib/editor/project-sources";
import { toolPanelIds, toolPanels } from "~/lib/projects/dock-layout";
import { createLiveConfig } from "~/lib/projects/live-config";
import { projectMainFile } from "~/lib/projects/main-file";
import { projectMetadataSchema } from "~/lib/projects/metadata";
import { projectPaths } from "~/lib/projects/paths";
import { createProjectDock } from "~/lib/projects/project-dock";
import type { ProjectRole } from "~/lib/projects/roles";
import { createProjectReview } from "~/lib/review/project-review";
import { holdAccountSettings } from "~/lib/settings/account-settings.browser";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";

export type { ReviewDraft } from "~/lib/review/project-review";

export type BottomPanel = "problems" | "output";

type ProjectSession = {
  connection: CollaborationConnection;
  events: ProjectBuildEvents;
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
};

export type ProjectFile = MemberProject["documents"][number];

type ProjectState = {
  gitBranch: string | null;
  nodes: MemberProject["nodes"];
  role: ProjectRole;
  canReview: boolean;
  canWrite: boolean;
  status: string;
  building: boolean;
  saving: boolean;
  /** Sources changed since the PDF was built. */
  sourceChanged: boolean;

  pdfTarget?: SyncTexBox;
  reveal?: { id: string; target: SourceReveal };
  bottomOpen: boolean;
  bottomPanel: BottomPanel;
};

function createProjectValue(data: MemberProject) {
  const [state, setState] = createStore<ProjectState>({
    nodes: data.nodes,
    gitBranch: data.gitBranch,
    role: data.role,
    canReview: data.canReview,
    canWrite: data.canWrite,
    status: "",
    building: false,
    saving: false,
    sourceChanged: false,
    bottomOpen: false,
    bottomPanel: "problems",
  });
  const [session, setSession] = createSignal<ProjectSession>();
  const [activeEditor, setActiveEditor] = createSignal<EditorView>();
  const [openDocuments, setOpenDocuments] = createSignal<
    ReturnType<CollaborativeDocuments["snapshot"]>
  >(new Map());

  const paths = createMemo(() => projectPaths(state.nodes));
  const files = createMemo(() => projectDocuments(state.nodes));
  const filesById = createMemo(
    () => new Map<string, ProjectFile>(files().map((item) => [item.id, item])),
  );
  const { config, configuredMain, configProblems, editConfig, onConfigChange } =
    createLiveConfig(
      data,
      paths,
      () => session()?.documents,
      () => state.canWrite,
      setStatus,
      refreshFiles,
    );
  const mainFile = createMemo(() => projectMainFile(paths(), configuredMain()));
  const dock = createProjectDock(data, files, filesById, mainFile);
  const { activePanelId, openFile, openOutput, toggleToolPanel } = dock;
  const review = createProjectReview(data.id, () =>
    dock.openToolPanel("review"),
  );
  const preview = createProjectPdf(
    data.id,
    data.initialBuild,
    () => state.building,
    dock.hasOutput,
    setStatus,
  );

  const sources = createProjectSources({
    data,
    files,
    mainFile,
    session,
    config,
    configProblems,
    setStatus,
  });
  const syncTexUrl = createMemo(() => {
    if (state.sourceChanged || preview.build()?.stale) return;
    const file = syncTexArtifact({
      build: preview.build(),
      pdfBuildId: preview.buildId(),
    });
    return file ? buildFileUrl(data.id, file) : undefined;
  });

  let metadata: AbortController | undefined;
  let metadataTag: string | null = null;
  let refreshQueue = Promise.resolve();
  let syncTex: SyncTexClient | undefined;
  let build: AbortController | undefined;
  let pendingAutoCompile: ReturnType<typeof setTimeout> | undefined;
  let lastEditAt: number | undefined;

  function setStatus(status: string) {
    setState((s) => {
      s.status = status;
    });
  }

  function setBottomOpen(open: boolean) {
    setState((s) => {
      s.bottomOpen = open;
    });
  }

  function showBottomPanel(panel: BottomPanel) {
    setState((s) => {
      s.bottomOpen = true;
      s.bottomPanel = panel;
    });
  }

  function toggleBottomPanel(panel: BottomPanel = state.bottomPanel) {
    if (state.bottomOpen && state.bottomPanel === panel) setBottomOpen(false);
    else showBottomPanel(panel);
  }

  function revealFile(id: string, target: SourceReveal) {
    setState((s) => {
      s.reveal = { id, target };
    });
    openFile(id);
  }

  function revealSource(path: string, line: number) {
    const entry = [...paths()].find(([, value]) => value === path);
    if (entry) revealFile(entry[0], { kind: "line", line });
  }

  function scheduleAutoCompile() {
    clearTimeout(pendingAutoCompile);
    pendingAutoCompile = undefined;
    const delay = session()?.preferences.get().compile.afterIdle ?? 0;
    if (!delay || !state.canWrite || !mainFile()) return;
    pendingAutoCompile = setTimeout(() => {
      pendingAutoCompile = undefined;
      if (state.building || state.saving) scheduleAutoCompile();
      else void compile({ auto: true });
    }, delay * 1000);
  }

  function refreshFiles() {
    const signal = metadata?.signal;
    refreshQueue = refreshQueue.then(async () => {
      if (!signal || signal.aborted) return;
      try {
        const response = await fetch(`/api/projects/${data.id}/metadata`, {
          headers: metadataTag ? { "If-None-Match": metadataTag } : {},
          signal,
        });
        if (response.status === 304 || signal.aborted) return;
        if (response.status === 401 || response.status === 404) {
          setState((s) => {
            s.role = "viewer";
            s.canReview = false;
            s.canWrite = false;
          });
          session()?.documents.update({
            textIds: new Set(),
            deleted: new Set(),
            canWrite: false,
          });
          return;
        }
        if (!response.ok) throw new Error("Project files are unavailable.");
        const next = v.parse(projectMetadataSchema, await response.json());
        if (signal.aborted) return;
        metadataTag = response.headers.get("ETag");
        const nextFiles = projectDocuments(next.nodes);
        sources.invalidate(next.sourceVersions);
        const currentIds = new Set(next.nodes.map(({ id }) => id));
        const deleted = new Set(
          state.nodes
            .filter(({ id }) => !currentIds.has(id))
            .map(({ id }) => id),
        );
        setState((s) => {
          s.nodes = next.nodes;
          s.gitBranch = next.gitBranch ?? null;
          s.role = next.role ?? (next.canWrite ? "editor" : "viewer");
          s.canReview = next.canReview ?? next.canWrite;
          s.canWrite = next.canWrite;
        });
        session()?.documents.update({
          canWrite: next.canWrite,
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
    const documents = session()?.documents;
    if (!documents) return;
    documents.flush();
    await savePendingSources(documents);
  }

  async function savePendingSources(documents: CollaborativeDocuments) {
    const current = await documents.synchronize();
    await Promise.all(
      [...current.values()]
        .filter((file) => file.hasPendingEdits())
        .map((file) => file.save()),
    );
  }

  async function formatActiveFile() {
    const id = activePanelId();
    if (!id) return;
    const path = filesById().get(id)?.path;
    if (!path || !fileProfile(path).latex) return;
    await formatOnSave(
      () =>
        session() && filesById().get(id)?.path === path
          ? session()?.documents.get(id)
          : undefined,
      config()?.fmt,
    );
  }

  async function save() {
    if (!state.canWrite || !session() || state.saving || state.building) return;
    setState((s) => {
      s.saving = true;
    });
    try {
      let formatFailed = false;
      try {
        await formatActiveFile();
      } catch {
        formatFailed = true;
      }
      if (!session()) return;
      if (mainFile() && session()?.preferences.get().compile.onSave) {
        await runCompile();
      } else {
        await saveSources();
        setStatus("Changes saved.");
      }
      if (formatFailed) setStatus(`${state.status} Could not format LaTeX.`);
    } catch {
      setStatus("Could not save. Check your connection and try again.");
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  let openedFirstBuild = false;

  async function compile(options: { auto?: boolean } = {}) {
    if (!state.saving) await runCompile(options);
  }

  async function runCompile(options: { auto?: boolean } = {}) {
    const path = mainFile()?.path;
    const active = session();
    if (!state.canWrite || !path || !active || state.building) return;
    const { connection: socket, events, documents, preferences } = active;
    clearTimeout(pendingAutoCompile);
    pendingAutoCompile = undefined;
    const controller = new AbortController();
    build = controller;
    setState((s) => {
      s.building = true;
      s.status = "Compiling…";
    });
    try {
      // Capture debounced edits before waiting for saves on the file sockets.
      documents.flush();
      const startedAfterEdit = lastEditAt;
      await savePendingSources(documents);
      const result = await requestCompilation({
        projectId: data.id,
        events,
        mainFile: path,
        lastEditAt: startedAfterEdit,
        fast: preferences.get().compile.fastPreview,
        ...options,
        signal: controller.signal,
        submit: (message) => socket.compile(message, controller.signal),
        onPreview: ({ pdf, jobId: id, revision }) => {
          const currentBuild = { id, revision };
          if (
            isCurrentBuild(preview.build(), currentBuild) ||
            !preview.build()?.current
          ) {
            preview.apply({
              type: "preview",
              pdf,
              build: currentBuild,
            });
          }
        },
      });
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
          if (!openedFirstBuild) {
            openedFirstBuild = true;
            const output = result.pdf.name;
            if (!dock.hasOutput(output)) openOutput(output, true);
          }
          if (lastEditAt === startedAfterEdit) {
            setState((s) => {
              s.sourceChanged = false;
              s.pdfTarget = undefined;
            });
          }
        }
        setStatus("Compilation complete.");
      }
    } catch {
      if (!controller.signal.aborted)
        setStatus("Could not compile. Try again.");
    } finally {
      if (!controller.signal.aborted)
        setState((s) => {
          s.building = false;
        });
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
    setState((s) => {
      s.pdfTarget = target ?? undefined;
    });
    const output = preview.path();
    if (target && output) openOutput(output, true);
    if (!target) setStatus("No PDF location was found for this line.");
  }

  async function showInSource(page: number, x: number, y: number) {
    const url = syncTexUrl();
    if (!url || !syncTex) return;
    const target = await syncTex.inverse(url, paths().values(), page, x, y);
    if (url !== syncTexUrl() || !target) return;
    revealSource(target.path, target.line);
  }

  onSettled(() => {
    syncTex = createSyncTexClient(createSyncTexWorker);
    const connection = new CollaborationConnection(data.id);
    const events = new ProjectBuildEvents(connection);
    const documents = new CollaborativeDocuments({
      projectId: data.id,
      userId: data.userId,
      onLocalEdit: dock.keepFile,
      onChange(id, value, local) {
        sources.changed(id, filesById().get(id)?.path, value);
        onConfigChange(id, value);
        if (!local) return;
        lastEditAt = performance.now();
        setState((s) => {
          s.sourceChanged = true;
          s.pdfTarget = undefined;
        });
        scheduleAutoCompile();
      },
      onDocuments: () => {
        setOpenDocuments(documents.snapshot());
      },
    });
    documents.update({
      canWrite: data.canWrite,
      deleted: new Set(),
      textIds: new Set(
        data.documents
          .filter(({ kind }) => kind === "text")
          .map(({ id }) => id),
      ),
    });

    const account = holdAccountSettings(data.userId);
    const preferences = account.account.store;
    const unsubscribePreferences = preferences.subscribe(() => {
      if (pendingAutoCompile) scheduleAutoCompile();
    });

    sources.open();
    setSession({ documents, preferences, connection, events });

    metadata = new AbortController();
    void review.refreshReviewThreads();
    const unsubscribe = events.subscribe((event) => {
      if (event.kind === "metadata" && event.source) {
        const { nodeId, objectKey } = event.source;
        sources.remote(nodeId, filesById().get(nodeId), objectKey);
      }
      if (event.kind === "snapshot") {
        preview.setBuild(event.snapshot);
      }
      if (event.kind === "review" || event.kind === "reconnected") {
        void review.refreshReviewThreads();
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
      unsubscribePreferences();
      metadata?.abort();
      unsubscribe();
      build?.abort();
      syncTex?.terminate();
      syncTex = undefined;
      sources.close();
      setSession(undefined);
      account.release();
      documents.destroy();
      events.close();
      connection.destroy();
    };
  });

  createHotkeys(
    [
      { hotkey: "Mod+S", callback: () => void save() },
      { hotkey: "Mod+Shift+B", callback: () => void compile() },
      ...toolPanelIds.map((id) => ({
        hotkey: toolPanels[id].shortcut,
        callback: () => toggleToolPanel(id),
      })),
      { hotkey: "Mod+J", callback: () => toggleBottomPanel() },
      { hotkey: "Mod+Shift+M", callback: () => toggleBottomPanel("problems") },
    ],
    { ignoreInputs: false },
  );

  return {
    id: data.id,
    name: data.name,
    userId: data.userId,
    /** The project's texfolia.toml, as it's edited. */
    get toolchain() {
      return config();
    },
    /** Reactive project state. Change it through the functions beside it. */
    state: state as Readonly<ProjectState>,
    ...dock,
    session,
    /** The source editor last focused, for panels that insert into it. */
    activeEditor,
    setActiveEditor,
    openDocuments,
    ...sources.api,
    files,
    filesById,
    paths,
    mainFile,
    preview,
    syncTexUrl,
    outputUrl: (path: string) => {
      const file = preview
        .build()
        ?.artifacts?.files.find((output) => output.path === path);
      return file ? buildFileUrl(data.id, file) : undefined;
    },
    setStatus,
    setBottomOpen,
    showBottomPanel,
    toggleBottomPanel,
    revealFile,
    revealSource,
    showInPdf,
    showInSource,
    refreshFiles,
    editConfig,
    saveSources,
    save,
    compile,
    ...review,
  };
}

export type ProjectContextValue = ReturnType<typeof createProjectValue>;

export const ProjectContext = createContext<ProjectContextValue>();

export function ProjectProvider(
  props: ParentProps<{ project: MemberProject }>,
) {
  const value = createProjectValue(props.project);
  return <ProjectContext value={value}>{props.children}</ProjectContext>;
}

export function useProject(): ProjectContextValue {
  const value = useContext(ProjectContext);
  if (!value) {
    throw new Error("useProject must be used inside ProjectProvider.");
  }
  return value;
}
