import { revalidate } from "@solidjs/router";
import {
  applyConfigEdit,
  type Config,
  CONFIG_FILENAME,
  type ConfigValue,
  editConfig as editConfigText,
} from "@texfolia/latex";
import { initLint, parseConfig } from "@texfolia/lint";
import { registerShortcut } from "@ui-sdk/core/shortcuts";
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

import {
  activateDockPanel,
  addDockPanel,
  createEmptyDockLayout,
  setDockPanelTitle,
  startDockPanelDrag,
  type DockLayout,
  type DockPanel,
} from "#/components/dock/dock";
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
import type { SourceReveal } from "#/features/editor/source-editor";
import {
  loadComments,
  type CommentSelection,
} from "#/features/projects/comments";
import { changeFile } from "#/features/projects/files";
import { projectDocuments, type MemberProject } from "#/features/projects/load";
import { projectMainFile } from "#/features/projects/main-file";
import { projectMetadataSchema } from "#/features/projects/metadata";
import { projectPaths } from "#/features/projects/paths";
import { holdAccountSettings } from "#/features/settings/account-settings.browser";
import type { AccountSettingsStore } from "#/features/settings/settings.functions";
import { encodeSource } from "#/lib/storage";
import { sourceUrl } from "#/lib/storage/browser";

/** What a new texfolia.toml starts with, before its first key. */
const newConfigText = `# Texfolia project settings, shared by everyone in this project and read by
# the texfolia command.
`;

export type RightPanel = "outline" | "collaboration" | "git" | "project";

export type ProjectSession = {
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
};

export type ProjectFile = MemberProject["documents"][number];

type ProjectState = {
  nodes: MemberProject["nodes"];
  canWrite: boolean;
  canComment: boolean;
  status: string;
  building: boolean;
  saving: boolean;
  /** Sources changed since the PDF was built. */
  sourceChanged: boolean;
  diagnostics: FileDiagnostic[];
  pdfTarget?: SyncTexBox;
  reveal?: { id: string; target: SourceReveal };
  commentSelection?: CommentSelection;
  leftOpen: boolean;
  rightPanel: RightPanel | null;
};

function toolchainDiagnostics(
  items: Parameters<typeof toToolchainDiagnostic>[0][],
) {
  return items.flatMap((item) => {
    const diagnostic = toToolchainDiagnostic(item);
    return diagnostic ? [diagnostic] : [];
  });
}

function initialLayout(data: MemberProject) {
  const first =
    data.documents.find((file) => file.id === data.mainFile?.id) ??
    data.documents[0];
  return first
    ? addDockPanel(createEmptyDockLayout(), filePanel(first))
    : createEmptyDockLayout();
}

function filePanel(file: ProjectFile): DockPanel {
  return {
    id: file.id,
    title: file.path,
    component: "editor",
    params: { node: { id: file.id, name: file.path, kind: file.kind } },
  };
}

function outputPanel(path: string): DockPanel {
  return {
    id: `out:${path}`,
    component: "generated",
    title: path,
    params: { path },
  };
}

function createProjectValue(data: MemberProject) {
  const [state, setState] = createStore<ProjectState>({
    nodes: data.nodes,
    canWrite: data.canWrite,
    canComment: data.canComment,
    status: "",
    building: false,
    saving: false,
    sourceChanged: false,
    diagnostics: [],
    leftOpen: data.assistantAvailable,
    rightPanel: "project",
  });
  const [layout, setLayout] = createSignal<DockLayout>(initialLayout(data));
  const [session, setSession] = createSignal<ProjectSession>();
  const [config, setConfig] = createSignal<Config | undefined>(data.toolchain);
  const [configuredMain, setConfiguredMain] = createSignal(
    data.configuredMainFile,
  );

  const preview = createProjectPdf(
    data.id,
    data.initialBuild,
    () => state.building,
    setStatus,
  );

  const paths = createMemo(() => projectPaths(state.nodes));
  const files = createMemo(() => projectDocuments(state.nodes));
  const filesById = createMemo(
    () => new Map<string, ProjectFile>(files().map((item) => [item.id, item])),
  );
  const mainFile = createMemo(() => projectMainFile(paths(), configuredMain()));
  const configId = createMemo(() => {
    for (const [id, path] of paths()) if (path === CONFIG_FILENAME) return id;
  });
  const activePanelId = createMemo(() => layout().activePanelId);
  // Editor tabs follow their file's path as it's renamed or moved.
  const dockLayout = createMemo(() => {
    let next = layout();
    for (const panel of Object.values(next.panels)) {
      const file = filesById().get(panel.id);
      if (file && panel.title !== file.path)
        next = setDockPanelTitle(next, panel.id, file.path);
    }
    return next;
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
  let connection: CollaborationConnection | undefined;
  let documents: CollaborativeDocuments | undefined;
  let events: ProjectBuildEvents | undefined;
  let syncTex: SyncTexClient | undefined;
  let build: AbortController | undefined;
  let preferences: AccountSettingsStore | undefined;
  let pendingAutoCompile: ReturnType<typeof setTimeout> | undefined;
  let lastEditAt: number | undefined;

  function setStatus(status: string) {
    setState((s) => {
      s.status = status;
    });
  }

  function setLeftOpen(open: boolean) {
    setState((s) => {
      s.leftOpen = open;
    });
  }

  function setRightPanel(panel: RightPanel | null) {
    setState((s) => {
      s.rightPanel = panel;
    });
  }

  function toggleRightPanel(panel: RightPanel) {
    setState((s) => {
      s.rightPanel = s.rightPanel === panel ? null : panel;
    });
  }

  function setCommentSelection(selection: CommentSelection | undefined) {
    setState((s) => {
      s.commentSelection = selection;
    });
  }

  /** Shows a panel, opening it first when it isn't in the dock. */
  function showPanel(panel: DockPanel) {
    setLayout((current) =>
      current.panels[panel.id]
        ? activateDockPanel(current, panel.id)
        : addDockPanel(current, panel),
    );
  }

  function openFile(id: string) {
    const file = filesById().get(id);
    if (file) showPanel(filePanel(file));
  }

  function dragFile(id: string, event: PointerEvent, el: HTMLElement) {
    const file = filesById().get(id);
    if (file) startDockPanelDrag(el, filePanel(file), event);
  }

  function openOutput(path: string) {
    showPanel(outputPanel(path));
  }

  function dragOutput(path: string, event: PointerEvent, el: HTMLElement) {
    startDockPanelDrag(el, outputPanel(path), event);
  }

  function openSearch() {
    showPanel({ id: "search", component: "search", title: "Search" });
  }

  function previewSource(id: string) {
    const file = filesById().get(id);
    if (!file) return;
    showPanel({
      id: `markdown:${id}`,
      component: "markdown",
      title: `Preview ${file.path}`,
      params: { path: file.path },
    });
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

  let configParse = 0;
  /** Reads texfolia.toml as it now stands, with the parser the CLI uses. */
  async function readConfigText(text: string) {
    const parse = ++configParse;
    try {
      await initLint();
    } catch {
      setStatus("Could not read texfolia.toml.");
      return;
    }
    if (parse !== configParse) return;
    const next = parseConfig(text, CONFIG_FILENAME).config;
    setConfig(next);
    setConfiguredMain(next?.compile?.main ?? null);
  }
  function applyConfigText(text: string) {
    void readConfigText(text);
  }

  /** Keeps texfolia.toml's document open, so its settings stay current. */
  function holdConfig() {
    const id = configId();
    if (id === undefined || !documents) return () => {};
    const release = documents.hold(id);
    const file = documents.get(id);
    void file?.whenReady().then(() => applyConfigText(file.text.toString()));
    return release;
  }

  /**
   * Sets or removes one texfolia.toml key through the file's collaborative
   * document, so collaborators see it as a typed change and comments stay.
   */
  async function editConfig(
    path: readonly string[],
    value: ConfigValue | undefined,
  ) {
    if (!state.canWrite || !documents)
      throw new Error("You can't change this project's settings.");
    const id = configId();
    if (id !== undefined) {
      await documents.edit(
        id,
        (file) => {
          const change = editConfigText(file.text.toString(), path, value);
          if (change)
            file.applyEdits([
              { from: change.from, to: change.to, insert: change.text },
            ]);
          applyConfigText(file.text.toString());
        },
        { latest: true },
      );
      return;
    }
    if (value === undefined) return;
    const root = state.nodes.find((node) => node.parentId === null);
    if (!root) throw new Error("This project has no root folder.");
    const text = applyConfigEdit(
      newConfigText,
      editConfigText(newConfigText, path, value),
    );
    await changeFile({
      type: "create",
      id: crypto.randomUUID(),
      projectId: data.id,
      parentId: root.id,
      name: CONFIG_FILENAME,
      kind: "text",
      content: encodeSource(new TextEncoder().encode(text)),
    });
    applyConfigText(text);
    await refreshFiles();
  }

  function scheduleAutoCompile() {
    clearTimeout(pendingAutoCompile);
    pendingAutoCompile = undefined;
    const delay = preferences?.get().compile.afterIdle ?? 0;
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
            s.canWrite = false;
            s.canComment = false;
          });
          documents?.update({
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
        const currentIds = new Set(next.nodes.map(({ id }) => id));
        const deleted = new Set(
          state.nodes
            .filter(({ id }) => !currentIds.has(id))
            .map(({ id }) => id),
        );
        setState((s) => {
          s.nodes = next.nodes;
          s.canWrite = next.canWrite;
          s.canComment = next.canComment ?? false;
        });
        documents?.update({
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
    if (!state.canWrite || !documents || state.saving || state.building) return;
    if (mainFile() && preferences?.get().compile.onSave) return compile();
    setState((s) => {
      s.saving = true;
    });
    try {
      await saveSources();
      setStatus("Changes saved.");
    } catch {
      setStatus("Could not save. Check your connection and try again.");
    } finally {
      setState((s) => {
        s.saving = false;
      });
    }
  }

  async function compile(options: { auto?: boolean } = {}) {
    const path = mainFile()?.path;
    const socket = connection;
    if (
      !state.canWrite ||
      !path ||
      !socket ||
      !documents ||
      !events ||
      state.building
    )
      return;
    clearTimeout(pendingAutoCompile);
    pendingAutoCompile = undefined;
    const controller = new AbortController();
    build = controller;
    setState((s) => {
      s.building = true;
      s.status = "Compiling…";
    });
    try {
      documents.flush();
      const startedAfterEdit = lastEditAt;
      const result = await requestCompilation({
        projectId: data.id,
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
      const diagnostics = toolchainDiagnostics(result.diagnostics);
      setState((s) => {
        s.diagnostics = diagnostics;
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
            const response = await fetch(sourceUrl(data.id, id), { signal });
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
    connection = new CollaborationConnection(data.id);
    events = new ProjectBuildEvents(connection);
    documents = new CollaborativeDocuments({
      projectId: data.id,
      userId: data.userId,
      connection,
      onChange(id, value, local) {
        if (id === configId()) applyConfigText(value);
        if (!local) return;
        lastEditAt = performance.now();
        setState((s) => {
          s.sourceChanged = true;
          s.pdfTarget = undefined;
        });
        scheduleAutoCompile();
      },
      onSaved: () => {},
      onClose: () => {},
      onDocuments: () => {},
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
    preferences = account.account.store;
    const unsubscribePreferences = preferences.subscribe(() => {
      if (pendingAutoCompile) scheduleAutoCompile();
    });

    const shortcuts = [
      registerShortcut("mod+s", () => void save()),
      registerShortcut("mod+shift+b", () => void compile()),
      registerShortcut("mod+shift+a", () => setLeftOpen(!state.leftOpen)),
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
        const diagnostics = toolchainDiagnostics(
          event.snapshot.current?.diagnostics ?? [],
        );
        setState((s) => {
          s.diagnostics = diagnostics;
        });
      }
      if (
        state.rightPanel === "collaboration" &&
        (event.kind === "comment" || event.kind === "reconnected")
      ) {
        revalidate(loadComments.keyFor(data.id));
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
    id: data.id,
    name: data.name,
    userId: data.userId,
    /** The project's texfolia.toml, as it's edited. */
    get toolchain() {
      return config();
    },
    assistantAvailable: data.assistantAvailable,
    /** Reactive project state. Change it through the functions beside it. */
    state: state as Readonly<ProjectState>,
    layout: dockLayout,
    setLayout,
    activePanelId,
    session,
    files,
    filesById,
    paths,
    mainFile,
    preview,
    syncTexUrl,
    problemsForPath: (path: string) =>
      state.diagnostics.filter((diagnostic) => diagnostic.path === path),
    outputUrl: (path: string) => {
      const file = preview
        .build()
        ?.artifacts?.files.find((output) => output.path === path);
      return file ? buildFileUrl(data.id, file) : undefined;
    },
    setStatus,
    setLeftOpen,
    setRightPanel,
    toggleRightPanel,
    setCommentSelection,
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
    holdConfig,
    editConfig,
    searchSources,
    saveSources,
    save,
    compile,
  };
}

export type ProjectContextValue = ReturnType<typeof createProjectValue>;

const ProjectContext = createContext<ProjectContextValue>();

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
