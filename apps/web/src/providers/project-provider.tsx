import { createHotkeys } from "@tanstack/solid-hotkeys";
import {
  applyConfigEdit,
  type Config,
  CONFIG_FILENAME,
  type ConfigValue,
  editConfig as editConfigText,
} from "@texfolia/latex";
import { initLint, parseConfig } from "@texfolia/lint";
import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  createStore,
  onSettled,
  useContext,
  type ParentProps,
} from "solid-js";
import * as v from "valibot";

import type { SourceReveal } from "~/components/editor/source-editor";
import {
  activateDockPanel,
  addDockPanel,
  createEmptyDockLayout,
  findDockEmpty,
  findDockGroup,
  keepDockPanel,
  listDockGroups,
  previewDockPanel,
  setDockPanelTitle,
  startDockPanelDrag,
  toggleDockPanel,
  type DockDropZone,
  type DockLayout,
  type DockPanel,
  type OpenDockPanelOptions,
} from "~/components/ui/dock/dock";
import { readProjectCommentThreads } from "~/data/projects/comments";
import { changeFile } from "~/data/projects/files";
import { projectDocuments, type MemberProject } from "~/data/projects/load";
import { CollaborationConnection } from "~/lib/collaboration/connection";
import { CollaborativeDocuments } from "~/lib/collaboration/documents";
import type { TextAnchor } from "~/lib/comments/anchor";
import type {
  CommentKind,
  ProjectCommentThreadItem,
} from "~/lib/comments/schema";
import { requestCompilation } from "~/lib/compile/compile-project";
import { ProjectBuildEvents } from "~/lib/compile/project-build-events";
import { buildFileUrl, isCurrentBuild } from "~/lib/compile/shared-pdf";
import { fileProfile } from "~/lib/editor/file-profile";
import {
  emptyAnalysis,
  type AnalyzeResponse,
  type FileDiagnostic,
} from "~/lib/editor/latex/analysis/analysis";
import { LatexAnalyzer } from "~/lib/editor/latex/analysis/analyzer";
import { latexCompletion } from "~/lib/editor/latex/analysis/completion";
import { formatOnSave } from "~/lib/editor/latex/format";
import { syncTexArtifact, type SyncTexBox } from "~/lib/editor/latex/synctex";
import {
  createSyncTexClient,
  type SyncTexClient,
} from "~/lib/editor/latex/synctex-client";
import {
  createAnalysisWorker,
  createSyncTexWorker,
} from "~/lib/editor/latex/workers";
import { createProjectPdf } from "~/lib/editor/project-pdf";
import { projectMainFile } from "~/lib/projects/main-file";
import { projectMetadataSchema } from "~/lib/projects/metadata";
import { projectPaths } from "~/lib/projects/paths";
import type { ProjectRole } from "~/lib/projects/roles";
import { holdAccountSettings } from "~/lib/settings/account-settings.browser";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import { encodeSource } from "~/lib/storage";
import { sourceUrl } from "~/lib/storage/browser";

/** What a new texfolia.toml starts with, before its first key. */
const newConfigText = `# Texfolia project settings, shared by everyone in this project and read by
# the texfolia command.
`;

export type ToolPanelId =
  | "chats"
  | "agent"
  | "search"
  | "outline"
  | "git"
  | "review"
  | "project"
  | "settings";

const toolPanels: Record<
  ToolPanelId,
  { title: string; position: DockDropZone; size?: number }
> = {
  chats: { title: "Chats", position: "left", size: 20 },
  agent: { title: "Agent", position: "left", size: 28 },
  search: { title: "Search", position: "right", size: 28 },
  outline: { title: "Outline", position: "right", size: 24 },
  git: { title: "Git", position: "right", size: 26 },
  review: { title: "Review", position: "right", size: 28 },
  project: { title: "Project", position: "right", size: 24 },
  settings: { title: "Settings", position: "right", size: 42 },
};

export function isToolPanelId(value: string): value is ToolPanelId {
  return Object.hasOwn(toolPanels, value);
}

function toolPanel(id: ToolPanelId): DockPanel {
  return { id, component: id, title: toolPanels[id].title };
}

export type ReviewDraft = {
  nodeId: string;
  path: string;
  kind: CommentKind;
  anchor?: TextAnchor;
};

export type BottomPanel = "problems" | "output";

export type ProjectSession = {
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

function initialLayout(data: MemberProject) {
  const first =
    data.documents.find((file) => file.id === data.mainFile?.id) ??
    data.documents[0];
  const base = first
    ? previewDockPanel(createEmptyDockLayout(), filePanel(first))
    : createEmptyDockLayout();
  return addDockPanel(base, toolPanel("project"), {
    position: "right",
    size: toolPanels.project.size,
    activate: !first,
  });
}

function hasDocumentPanel(layout: DockLayout, tabs: readonly string[]) {
  return tabs.some((id) => {
    const panel = layout.panels[id];
    return panel ? !isToolPanelId(panel.component) : false;
  });
}

function documentTarget(layout: DockLayout): OpenDockPanelOptions {
  if (findDockEmpty(layout.root)) return {};
  const active = layout.activeGroupId
    ? findDockGroup(layout.root, layout.activeGroupId)
    : undefined;
  if (active && hasDocumentPanel(layout, active.tabs)) {
    return { groupId: active.id };
  }
  const group = listDockGroups(layout.root).find((candidate) =>
    hasDocumentPanel(layout, candidate.tabs),
  );
  if (group) return { groupId: group.id };
  return { position: "left" };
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
  const [compact, setCompact] = createSignal(true);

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
  const [layout, setLayout] = createSignal<DockLayout>(initialLayout(data));
  const [session, setSession] = createSignal<ProjectSession>();
  const [openDocuments, setOpenDocuments] = createSignal<
    ReturnType<CollaborativeDocuments["snapshot"]>
  >(new Map());
  const [config, setConfig] = createSignal<Config | undefined>(data.toolchain);
  const [configuredMain, setConfiguredMain] = createSignal(
    data.configuredMainFile,
  );
  const [reviewThreads, setReviewThreads] = createSignal<
    ProjectCommentThreadItem[]
  >([]);
  const [reviewLoading, setReviewLoading] = createSignal(false);
  const [selectedReviewThreadId, setSelectedReviewThreadId] = createSignal<
    string | null
  >(null);
  const [reviewDraft, setReviewDraft] = createSignal<ReviewDraft | null>(null);

  let reviewQueue = Promise.resolve();
  function refreshReviewThreads() {
    reviewQueue = reviewQueue.then(async () => {
      setReviewLoading(true);
      try {
        const list = await readProjectCommentThreads({ projectId: data.id });
        setReviewThreads(list);
      } catch {
        // Ignore transient errors during background refresh.
      } finally {
        setReviewLoading(false);
      }
    });
    return reviewQueue;
  }

  function startReviewDraft(draft: ReviewDraft) {
    setReviewDraft(draft);
    openToolPanel("review");
  }

  function clearReviewDraft() {
    setReviewDraft(null);
  }

  function selectReviewThread(threadId: string | null) {
    setSelectedReviewThreadId(threadId);
    if (threadId) openToolPanel("review");
  }

  const preview = createProjectPdf(
    data.id,
    data.initialBuild,
    () => state.building,
    (path) => Boolean(layout().panels[outputPanel(path).id]),
    setStatus,
  );

  const paths = createMemo(() => projectPaths(state.nodes));
  const files = createMemo(() => projectDocuments(state.nodes));
  const filesById = createMemo(
    () => new Map<string, ProjectFile>(files().map((item) => [item.id, item])),
  );
  const mainFile = createMemo(() => projectMainFile(paths(), configuredMain()));
  const analyzer = new LatexAnalyzer(createAnalysisWorker);
  const [configProblems, setConfigProblems] = createSignal<FileDiagnostic[]>(
    [],
  );
  const [result, setResult] = createSignal<AnalyzeResponse>();
  const [syntax, setSyntax] = createSignal(new Map<string, FileDiagnostic[]>());
  const analysis = () => result()?.analysis ?? emptyAnalysis;
  const filePaths = createMemo(() => files().map(({ path }) => path));
  const completion = createMemo(() => latexCompletion(analysis, filePaths()));
  const problems = createMemo(() => {
    const open = syntax();
    const paths = new Set(filePaths());
    return [
      ...analysis().problems,
      ...configProblems(),
      ...(result()?.lint ?? []).filter((item) => !open.has(item.path)),
      ...Array.from(open.values()).flat(),
    ].filter((item) => paths.has(item.path));
  });

  function publishSyntax(path: string, items: FileDiagnostic[] | undefined) {
    setSyntax((previous) => {
      const next = new Map(previous);
      if (items) next.set(path, items);
      else next.delete(path);
      return next;
    });
  }

  createEffect(
    () => ({ active: session(), rules: config()?.lint?.rules }),
    ({ active, rules }) => {
      if (active) analyzer.setLintRules(rules);
    },
  );
  createEffect(
    () => ({ active: session(), paths: filePaths(), main: mainFile()?.path }),
    ({ active, paths, main }) => {
      if (active) analyzer.setProject(paths, main);
    },
  );
  const sourceText = new Map(Object.entries(data.sourceContents));
  const versions = new Map(
    Object.entries(data.sourceVersions).map(([id, source]) => [
      id,
      source.objectKey,
    ]),
  );
  const reads = new Map<string, AbortController>();
  async function readSource(file: ProjectFile, objectKey?: string | null) {
    const { id, path } = file;
    if (file.kind !== "text" || !fileProfile(path).analyze) return;
    reads.get(id)?.abort();
    const live = documents?.get(id);
    if (live?.getStatus().ready) {
      analyzer.update(path, live.text.toString());
      return;
    }
    const saved = sourceText.get(id);
    if (saved !== undefined && objectKey === undefined) {
      analyzer.update(path, saved);
      return;
    }
    const controller = new AbortController();
    reads.set(id, controller);
    const { signal } = controller;
    try {
      const response = await fetch(sourceUrl(data.id, id, objectKey), {
        signal,
      });
      if (!response.ok) throw new Error(`Could not read ${path}.`);
      const text = await response.text();
      if (!signal.aborted) {
        sourceText.set(id, text);
        analyzer.update(path, text);
      }
    } catch {
      if (!signal.aborted) setStatus(`Could not analyze ${path}.`);
    } finally {
      if (reads.get(id) === controller) reads.delete(id);
    }
  }

  createEffect(
    () => ({ active: session(), sources: files() }),
    ({ active, sources }) => {
      if (!active) return;
      let cancelled = false;
      async function readSources() {
        for (let i = 0; !cancelled && i < sources.length; i += 6) {
          await Promise.all(
            sources.slice(i, i + 6).map((file) => readSource(file)),
          );
        }
      }
      void readSources();
      return () => {
        cancelled = true;
        for (const controller of reads.values()) controller.abort();
        reads.clear();
      };
    },
  );

  const configId = createMemo(() => {
    for (const [id, path] of paths()) if (path === CONFIG_FILENAME) return id;
  });
  const [fileSelection, setFileSelection] = createSignal<string[]>([]);
  const activePanelId = createMemo(() => layout().activePanelId);
  // Editor tabs follow their file's path as it's renamed or moved.
  const dockLayout = createMemo(() => {
    let next = layout();
    for (const panel of Object.values(next.panels)) {
      const preview = panel.component === "preview";
      const file = filesById().get(
        preview ? panel.id.slice("preview:".length) : panel.id,
      );
      if (!file) continue;
      const title = preview ? `Preview ${file.path}` : file.path;
      if (panel.title !== title)
        next = setDockPanelTitle(next, panel.id, title);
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

  function isToolPanelOpen(id: ToolPanelId) {
    return Boolean(layout().panels[id]);
  }

  function openToolPanel(id: ToolPanelId) {
    const spec = toolPanels[id];
    setLayout((current) =>
      addDockPanel(current, toolPanel(id), {
        position: spec.position,
        size: spec.size,
      }),
    );
  }

  function toggleToolPanel(id: ToolPanelId) {
    const spec = toolPanels[id];
    setLayout((current) =>
      toggleDockPanel(current, toolPanel(id), {
        position: spec.position,
        size: spec.size,
      }),
    );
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

  function showPanel(panel: DockPanel, keep = true) {
    setLayout((current) => {
      if (current.panels[panel.id]) {
        const next = keep ? keepDockPanel(current, panel.id) : current;
        return activateDockPanel(next, panel.id);
      }
      const target = documentTarget(current);
      return keep
        ? addDockPanel(current, panel, target)
        : previewDockPanel(current, panel, target);
    });
  }

  function openFile(id: string, keep = false) {
    const file = filesById().get(id);
    if (file) showPanel(filePanel(file), keep);
  }

  function dragFile(id: string, event: PointerEvent, el: HTMLElement) {
    const file = filesById().get(id);
    if (file) startDockPanelDrag(el, filePanel(file), event);
  }

  function openOutput(path: string, keep = false) {
    showPanel(outputPanel(path), keep);
  }

  function dragOutput(path: string, event: PointerEvent, el: HTMLElement) {
    startDockPanelDrag(el, outputPanel(path), event);
  }

  function openSearch() {
    openToolPanel("search");
  }

  function previewSource(id: string) {
    const file = filesById().get(id);
    if (!file) return;
    showPanel({
      id: `preview:${id}`,
      component: "preview",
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
    const { config: next, diagnostics } = parseConfig(text, CONFIG_FILENAME);
    setConfigProblems(
      diagnostics.map((item) => ({ ...item, path: CONFIG_FILENAME })),
    );
    setConfig(next);
    setConfiguredMain(next?.compile?.main ?? null);
  }
  function applyConfigText(text: string) {
    void readConfigText(text);
  }

  createEffect(
    () => session() && configId(),
    (id) => {
      if (!documents) return;
      if (!id) {
        configParse++;
        setConfig(undefined);
        setConfigProblems([]);
        setConfiguredMain(null);
        return;
      }
      const release = documents.hold(id);
      const file = documents.get(id);
      if (file?.getStatus().ready) applyConfigText(file.text.toString());
      return release;
    },
  );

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
            s.role = "viewer";
            s.canReview = false;
            s.canWrite = false;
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
        for (const [id, key] of versions) {
          if (next.sourceVersions[id]?.objectKey !== key) sourceText.delete(id);
        }
        versions.clear();
        for (const [id, source] of Object.entries(next.sourceVersions))
          versions.set(id, source.objectKey);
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
          ? documents?.get(id)
          : undefined,
      config()?.fmt,
    );
  }

  async function save() {
    if (!state.canWrite || !documents || state.saving || state.building) return;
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
      if (mainFile() && preferences?.get().compile.onSave) {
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
      // Capture debounced edits before waiting for saves on the file sockets.
      documents.flush();
      const startedAfterEdit = lastEditAt;
      await savePendingSources(documents);
      const result = await requestCompilation({
        projectId: data.id,
        events,
        mainFile: path,
        lastEditAt: startedAfterEdit,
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
            if (!layout().panels[outputPanel(output).id])
              openOutput(output, true);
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
    const narrow = window.matchMedia("(width < 48rem)");
    function resize() {
      setCompact(narrow.matches);
    }
    resize();
    narrow.addEventListener("change", resize);
    syncTex = createSyncTexClient(createSyncTexWorker);
    connection = new CollaborationConnection(data.id);
    events = new ProjectBuildEvents(connection);
    documents = new CollaborativeDocuments({
      projectId: data.id,
      userId: data.userId,
      onLocalEdit(id) {
        if (layout().panels[id]?.preview)
          setLayout((current) => keepDockPanel(current, id));
      },
      onChange(id, value, local) {
        sourceText.set(id, value);
        reads.get(id)?.abort();
        const path = filesById().get(id)?.path;
        if (path && fileProfile(path).analyze) analyzer.update(path, value);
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
      onDocuments: () => {
        if (documents) setOpenDocuments(documents.snapshot());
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
    preferences = account.account.store;
    const unsubscribePreferences = preferences.subscribe(() => {
      if (pendingAutoCompile) scheduleAutoCompile();
    });

    analyzer.open(setResult);
    setSession({ documents, preferences: account.account.store });

    metadata = new AbortController();
    void refreshReviewThreads();
    const unsubscribe = events.subscribe((event) => {
      if (event.kind === "metadata" && event.source) {
        const { nodeId, objectKey } = event.source;
        versions.set(nodeId, objectKey);
        const file = filesById().get(nodeId);
        if (file && !documents?.get(nodeId)?.getStatus().ready) {
          sourceText.delete(nodeId);
          void readSource(file, objectKey);
        }
      }
      if (event.kind === "snapshot") {
        preview.setBuild(event.snapshot);
      }
      if (event.kind === "review" || event.kind === "reconnected") {
        void refreshReviewThreads();
      }
      if (
        (event.kind === "metadata" && !event.source) ||
        event.kind === "reconnected" ||
        event.kind === "access-revoked"
      )
        void refreshFiles();
    });

    return () => {
      narrow.removeEventListener("change", resize);
      clearTimeout(pendingAutoCompile);
      unsubscribePreferences();
      metadata?.abort();
      unsubscribe();
      build?.abort();
      syncTex?.terminate();
      syncTex = undefined;
      analyzer.close();
      setSession(undefined);
      account.release();
      documents?.destroy();
      events?.close();
      connection?.destroy();
    };
  });

  createHotkeys(
    [
      { hotkey: "Mod+S", callback: () => void save() },
      { hotkey: "Mod+Shift+B", callback: () => void compile() },
      { hotkey: "Mod+Shift+A", callback: () => toggleToolPanel("agent") },
      { hotkey: "Mod+Shift+H", callback: () => toggleToolPanel("chats") },
      { hotkey: "Mod+Shift+F", callback: () => toggleToolPanel("search") },
      { hotkey: "Mod+Shift+O", callback: () => toggleToolPanel("outline") },
      { hotkey: "Mod+Shift+G", callback: () => toggleToolPanel("git") },
      { hotkey: "Mod+Shift+R", callback: () => toggleToolPanel("review") },
      { hotkey: "Mod+Shift+E", callback: () => toggleToolPanel("project") },
      { hotkey: "Mod+,", callback: () => toggleToolPanel("settings") },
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
    layout: dockLayout,
    setLayout,
    activePanelId,
    fileSelection,
    setFileSelection,
    session,
    openDocuments,
    savedText: (id: string) => sourceText.get(id),
    files,
    filesById,
    paths,
    mainFile,
    preview,
    syncTexUrl,
    problems,
    publishSyntax,
    get completion() {
      return completion();
    },
    problemsForPath: (path: string) =>
      path === CONFIG_FILENAME
        ? configProblems()
        : analysis().problems.filter((diagnostic) => diagnostic.path === path),
    outputUrl: (path: string) => {
      const file = preview
        .build()
        ?.artifacts?.files.find((output) => output.path === path);
      return file ? buildFileUrl(data.id, file) : undefined;
    },
    setStatus,
    compact,
    isToolPanelOpen,
    openToolPanel,
    toggleToolPanel,
    setBottomOpen,
    showBottomPanel,
    toggleBottomPanel,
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
    editConfig,
    searchSources,
    saveSources,
    save,
    compile,
    reviewThreads,
    reviewLoading,
    selectedReviewThreadId,
    reviewDraft,
    refreshReviewThreads,
    startReviewDraft,
    clearReviewDraft,
    selectReviewThread,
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
