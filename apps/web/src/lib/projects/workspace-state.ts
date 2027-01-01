import { hashKey, type QueryClient } from "@tanstack/react-query";
import { Store } from "@tanstack/react-store";
import type { Config } from "@texfolia/latex";
import type { SyncTex } from "@texfolia/synctex";

import type { EditorDiagnostic } from "#components/editor/code-editor.tsx";
import { startDockPanelDrag } from "#components/ui/dock/dock-primitive.ts";
import {
  findDockEmpty,
  findDockGroup,
  findDockGroupByPanel,
  listDockGroups,
} from "#components/ui/dock/layout.ts";
import {
  addDockPanel,
  keepDockPanel,
  previewDockPanel,
  removeDockPanel,
  setDockPanelTitle,
  splitDockPanel,
} from "#components/ui/dock/operations.ts";
import type {
  DockLayout,
  DockSplitDirection,
  OpenDockPanelOptions,
} from "#components/ui/dock/types.ts";
import { createCollabSession } from "#lib/editor/collab-session.ts";
import {
  emptyAnalysis,
  type LatexAnalysis,
  type TextDelta,
} from "#lib/editor/latex/analysis/analysis.ts";
import type { OutlineEntry } from "#lib/editor/latex/analysis/outline.ts";
import type { Person } from "#lib/editor/protocol.ts";
import type { SourceSelectionRange } from "#lib/editor/source-annotations.ts";
import type { EditorActions } from "#lib/projects/commands.ts";
import { createAnchor, type TextAnchor } from "#lib/review/anchor.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

import { type AgentContext, contextLabel } from "./agent-context.ts";
import { compileWhenIdle } from "./build.ts";
import { createDockLayoutPersistence } from "./dock-layout-storage.ts";
import {
  defaultProjectDockLayout,
  diffPanel,
  filePanel,
  outputPanel,
  previewPanel,
  toolPanel,
  type ToolPanelId,
} from "./dock-layout.ts";
import { DocumentSessions } from "./document-sessions.ts";
import { readProjectSources } from "./files.functions.ts";
import {
  type BottomPanel,
  defaultBottom,
  defaultSidebars,
  moveTool,
  resizeSidebar,
  type Side,
  sidebarFor,
  type SidebarTool,
  type WorkspaceLayout,
} from "./sidebar-layout.ts";
import {
  type ProjectWorkspace,
  projectWorkspaceQuery,
} from "./workspace.functions.ts";

export type WorkspaceNode = ProjectWorkspace["nodes"][number];

export type MobilePage =
  | Exclude<ToolPanelId, "project" | "settings">
  | "files"
  | "editor"
  | "pdf"
  | "diff";

export type DraftReview = TextAnchor & {
  kind: "comment" | "suggestion";
  nodeId: string;
};

/** Fills a pane that waits for a document before it adds to the active one. */
function documentTarget(layout: DockLayout): OpenDockPanelOptions {
  const groupId = layout.activeGroupId ?? undefined;
  return findDockEmpty(layout.root)
    ? { position: "center" }
    : { groupId, position: "center" };
}

export type Cursor = { line: number; col: number; selected: number };

interface WorkspaceState extends WorkspaceLayout {
  compact: boolean;
  mobilePage: MobilePage;
  /** The palette lists commands and files, or only files. */
  palette: "all" | "files" | null;
  shareDialogOpen: boolean;
  settingsDialogOpen: boolean;
  createEntryRequest: {
    kind: "text" | "folder";
    parentId?: string | null;
    groupId?: string;
  } | null;
  /** What commands can do in each open editor. */
  actionsByFile: Record<string, EditorActions | null>;
  /** The file that was active before another kind of tab took focus. */
  lastFileId: string | null;
  /** Where the cursor is in each file that has been opened. */
  cursorByFile: Record<string, Cursor | undefined>;
  fileSelection: string[];
  diagnosticsByPath: Record<string, EditorDiagnostic[]>;
  /** The other tabs that have the project open. */
  collaborators: Person[];
  /** The `clientId` of the collaborator whose cursor the editor follows. */
  followingId: string | null;
  /** The project's `texfolia.toml` as it reads now, once it has been parsed. */
  config: Config | undefined;
  /** Files with edits that the server has not confirmed yet. */
  unsaved: ReadonlySet<string>;
  saving: boolean;
  compiling: boolean;
  statusText: string;
  reveal: { nodeId: string; line: number; seq: number } | null;
  synctexTarget: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null;
  draftReview: DraftReview | null;
  selectedAnnotationId: string | null;
  agentThreadId: string;
  /** What the next message to the agent is about. */
  agentContext: AgentContext[];
}

/** The newest text of a file, from its live document while it is open here. */
export interface SourceText {
  readonly text: string;
  open: boolean;
}

/** Hears that a file's text changed. Without `changes`, all of it can be new. */
type TextListener = (nodeId: string, changes?: readonly TextDelta[]) => void;

/** Enough to stay well inside a Worker's memory in one request. */
const maxSourcesPerRequest = 50;
const maxSourceRequests = 3;
/** Closed files that stay connected, for when someone goes back to them. */
const keptDocuments = 5;

export function mainNodeOf({ nodes, mainFile }: ProjectWorkspace) {
  return (
    nodes.find((node) => node.path === mainFile) ??
    nodes.find((node) => node.kind === "text") ??
    null
  );
}

export function pdfPathOf({ mainFile }: ProjectWorkspace) {
  return mainFile.replace(/\.tex$/i, ".pdf");
}

/** The files that the last good build made, with its PDF first. */
export function outputPathsOf(project: ProjectWorkspace) {
  const { preview } = project.builds;
  if (!preview) return [];
  const pdf = pdfPathOf(project);
  return [pdf, ...preview.outputs.filter((path) => path !== pdf).toSorted()];
}

export function outputUrlOf(project: ProjectWorkspace, path: string) {
  const { preview } = project.builds;
  return path === pdfPathOf(project)
    ? preview?.pdfUrl
    : `${preview?.outputsUrl}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export function activeFileId({ layout }: Pick<WorkspaceState, "layout">) {
  const panel = layout.activePanelId
    ? layout.panels[layout.activePanelId]
    : undefined;
  return panel?.component === "editor" ? panel.id : null;
}

/** Everything the editors have reported, with the file it is in. */
export function problemsOf(
  diagnosticsByPath: Record<string, EditorDiagnostic[]>,
) {
  return Object.entries(diagnosticsByPath).flatMap(([path, found]) =>
    found.map((problem) => ({ ...problem, path })),
  );
}

function fileRefs({ nodes }: ProjectWorkspace) {
  return nodes.flatMap(({ id, path, kind }) =>
    kind === "folder" ? [] : [{ id, path, kind }],
  );
}

function defaultLayout(project: ProjectWorkspace) {
  return {
    layout: defaultProjectDockLayout(
      fileRefs(project),
      mainNodeOf(project)?.id,
    ),
    sidebars: defaultSidebars(),
    bottom: defaultBottom,
  };
}

export interface WorkspaceOptions {
  queryClient: QueryClient;
  projectId: string;
  userId: string;
  userName: string;
  /** The main file's text, so that it shows before the rest has loaded. */
  mainSource?: { nodeId: string; text: string };
}

/**
 * What one person sees and does in an open project. The project itself lives in
 * the query cache; components read it with `useProject`, and the state here
 * with `useWorkspaceState`.
 */
export class ProjectWorkspaceState {
  readonly projectId: string;
  readonly userId: string;
  readonly userName: string;
  /** Names this tab to the other people in the project. */
  readonly clientId = crypto.randomUUID();
  readonly store: Store<WorkspaceState>;
  /** Changes on every keystroke, so it is kept apart from the rest. */
  readonly texts: Store<Record<string, SourceText | undefined>>;
  readonly analysis = new Store<{
    analysis: LatexAnalysis;
    outline: OutlineEntry[];
  }>({ analysis: emptyAnalysis, outline: [] });

  readonly documents = new DocumentSessions({
    connect: (nodeId) =>
      createCollabSession({
        projectId: this.projectId,
        nodeId,
        clientId: this.clientId,
        userId: this.userId,
        userName: this.userName,
        onTextChange: (...change) => this.#edited(nodeId, ...change),
        onPendingChange: (pending) => this.#setUnsaved(nodeId, pending),
      }),
    onClose: (nodeId) => void this.#documentClosed(nodeId),
  });
  pendingSave: Promise<boolean> | null = null;
  editedSinceBuild = false;
  idleCompile: ReturnType<typeof setTimeout> | undefined;
  /** Links the PDF that shows to its source. It can take hundreds of megabytes. */
  synctex: { url: string; map: Promise<SyncTex | undefined> } | null = null;

  readonly #queryClient: QueryClient;
  readonly #persistence: ReturnType<typeof createDockLayoutPersistence>;
  readonly #compactQuery = globalThis.window?.matchMedia("(width < 48rem)");
  readonly #requested = new Set<string>();
  readonly #textListeners = new Set<TextListener>();
  #revealSeq = 0;

  constructor(options: WorkspaceOptions) {
    const { queryClient, projectId, userId, userName, mainSource } = options;
    this.#queryClient = queryClient;
    this.projectId = projectId;
    this.userId = userId;
    this.userName = userName;
    this.#persistence = createDockLayoutPersistence({ userId, projectId });
    this.texts = new Store<Record<string, SourceText | undefined>>(
      mainSource
        ? { [mainSource.nodeId]: { text: mainSource.text, open: false } }
        : {},
    );
    this.store = new Store<WorkspaceState>({
      ...this.#persistence.restore(
        {
          filesById: new Map(
            fileRefs(this.project).map((file) => [file.id, file]),
          ),
          outputPaths: new Set(outputPathsOf(this.project)),
        },
        () => defaultLayout(this.project),
      ),
      compact: this.#compactQuery?.matches ?? false,
      mobilePage: "editor",
      palette: null,
      shareDialogOpen: false,
      settingsDialogOpen: false,
      createEntryRequest: null,
      actionsByFile: {},
      lastFileId: null,
      cursorByFile: {},
      fileSelection: [],
      diagnosticsByPath: {},
      collaborators: [],
      followingId: null,
      config: undefined,
      unsaved: new Set<string>(),
      saving: false,
      compiling: false,
      statusText: "Ready",
      reveal: null,
      synctexTarget: null,
      draftReview: null,
      selectedAnnotationId: null,
      agentThreadId: this.#savedAgentThread() ?? crypto.randomUUID(),
      agentContext: [],
    });
  }

  get project(): ProjectWorkspace {
    const { queryKey } = projectWorkspaceQuery(this.projectId);
    const project = this.#queryClient.getQueryData(queryKey);
    if (!project) throw new Error("The project is not loaded.");
    return project;
  }

  /** Calls back when the server's copy of the project has changed. */
  onProjectChange(listener: () => void) {
    const { queryKey } = projectWorkspaceQuery(this.projectId);
    const key = hashKey(queryKey);
    return this.#queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type === "updated" &&
        event.action.type === "success" &&
        event.query.queryHash === key
      )
        listener();
    });
  }

  get settings() {
    const viewer = this.#queryClient.getQueryData(viewerQuery.queryKey);
    if (!viewer) throw new Error("The settings are not loaded.");
    return viewer.settings;
  }

  get state() {
    return this.store.state;
  }

  update(changes: Partial<WorkspaceState>) {
    this.store.setState((state) => ({ ...state, ...changes }));
  }

  /** Follows the window until the function that it returns is called. */
  connectWindow() {
    this.selectAgentThread(this.state.agentThreadId);
    this.documents.keep(keptDocuments);

    const query = this.#compactQuery;
    if (!query) return;
    const syncCompact = () => this.update({ compact: query.matches });
    query.addEventListener("change", syncCompact);

    const onPageHide = () => this.#persistence.flush();
    window.addEventListener("pagehide", onPageHide);

    return () => {
      clearTimeout(this.idleCompile);
      this.documents.keep(0);
      query.removeEventListener("change", syncCompact);
      window.removeEventListener("pagehide", onPageHide);
      this.#persistence.dispose();
    };
  }

  node(nodeId: string): WorkspaceNode | undefined {
    return this.project.nodes.find(({ id }) => id === nodeId);
  }

  /** The newest text of a file, for event handlers. */
  async loadText({ id, draft }: WorkspaceNode) {
    const known = this.texts.state[id];
    // Others can be typing in a draft that is not open here.
    if (!known || (draft && !known.open)) await this.#fetchTexts([id]);
    return this.texts.state[id]?.text ?? "";
  }

  /** Loads the text of those files that have not been read yet. */
  async loadMissingTexts(nodes: readonly WorkspaceNode[]) {
    const missing = nodes.flatMap(({ id, kind }) =>
      kind === "text" && !this.texts.state[id] && !this.#requested.has(id)
        ? [id]
        : [],
    );
    for (const id of missing) this.#requested.add(id);
    try {
      await this.#fetchTexts(missing);
    } finally {
      for (const id of missing) this.#requested.delete(id);
    }
  }

  async #fetchTexts(nodeIds: string[]) {
    const batches: string[][] = [];
    for (let from = 0; from < nodeIds.length; from += maxSourcesPerRequest)
      batches.push(nodeIds.slice(from, from + maxSourcesPerRequest));
    const readBatches = async () => {
      for (let batch; (batch = batches.shift());) {
        const sources = await readProjectSources({
          data: { projectId: this.projectId, nodeIds: batch },
        });
        this.texts.setState((texts) => {
          const next = { ...texts };
          for (const { nodeId, text } of sources)
            if (!next[nodeId]?.open) next[nodeId] = { text, open: false };
          return next;
        });
        for (const { nodeId } of sources) this.#textChanged(nodeId);
      }
    };
    await Promise.all(Array.from({ length: maxSourceRequests }, readBatches));
  }

  /** Calls back when the text of one file has changed. */
  onTextChange(listener: TextListener) {
    this.#textListeners.add(listener);
    return () => void this.#textListeners.delete(listener);
  }

  #textChanged(nodeId: string, changes?: readonly TextDelta[]) {
    for (const listener of this.#textListeners) listener(nodeId, changes);
  }

  /** Takes over a live document's text, which is read only when it is needed. */
  #edited(
    nodeId: string,
    live: { toString(): string },
    isLocal: boolean,
    changes?: readonly TextDelta[],
  ) {
    let text: string | undefined;
    const source: SourceText = {
      open: true,
      get text() {
        return (text ??= live.toString());
      },
    };
    this.texts.setState((texts) => ({ ...texts, [nodeId]: source }));
    this.#textChanged(nodeId, changes);
    if (!isLocal) return;
    this.editedSinceBuild = true;
    this.stopFollowing();
    compileWhenIdle(this);
  }

  setCursor(nodeId: string, cursor: Cursor) {
    this.update({
      cursorByFile: { ...this.state.cursorByFile, [nodeId]: cursor },
    });
  }

  #setUnsaved(nodeId: string, isUnsaved: boolean) {
    if (this.state.unsaved.has(nodeId) === isUnsaved) return;
    const unsaved = new Set(this.state.unsaved);
    if (isUnsaved) unsaved.add(nodeId);
    else unsaved.delete(nodeId);
    this.update({ unsaved });
  }

  /** Follows the server's copy of a file again, now that nothing is live here. */
  async #documentClosed(nodeId: string) {
    this.#setUnsaved(nodeId, false);
    this.texts.setState((texts) => {
      const known = texts[nodeId];
      return known ? { ...texts, [nodeId]: { ...known, open: false } } : texts;
    });
    this.#textChanged(nodeId);
    // Without a connection the last text stays until the project reloads.
    if (this.node(nodeId)) await this.#fetchTexts([nodeId]).catch(() => {});
  }

  /** Reloads the project, and the text of files that changed in it. */
  async refresh() {
    const before = new Map(this.project.nodes.map((node) => [node.id, node]));
    await this.#queryClient.refetchQueries(
      projectWorkspaceQuery(this.projectId),
      { throwOnError: true },
    );
    if (this.synctex?.url !== this.project.builds.preview?.synctexUrl)
      this.synctex = null;
    const changed = this.project.nodes.flatMap(({ id, objectKey, draft }) => {
      const known = before.get(id);
      return known &&
        (known.objectKey !== objectKey || known.draft || draft) &&
        this.texts.state[id]?.open === false
        ? [id]
        : [];
    });
    await this.#fetchTexts(changed);
  }

  /** The file being edited. Another kind of tab, such as a PDF, keeps it. */
  get currentFileId() {
    const { state } = this;
    return (
      activeFileId(state) ??
      state.lastFileId ??
      mainNodeOf(this.project)?.id ??
      null
    );
  }

  /** What commands do to the file being edited. */
  get editorActions(): EditorActions | null {
    return this.state.actionsByFile[this.currentFileId ?? ""] ?? null;
  }

  /** Whether a tab shows, or every text file before it has its editor. */
  mayOpenEditor(nodeId: string, { layout, actionsByFile }: WorkspaceState) {
    const groups = listDockGroups(layout.root);
    if (groups.some(({ activeTab }) => activeTab === nodeId)) return true;
    const waiting = [
      ...groups.map(({ activeTab }) => activeTab),
      ...groups.flatMap(({ tabs }) => tabs),
    ].find(
      (id) =>
        id !== null && !(id in actionsByFile) && this.node(id)?.kind === "text",
    );
    return waiting === undefined || waiting === nodeId;
  }

  registerEditorActions(nodeId: string, actions: EditorActions | null) {
    this.update({
      actionsByFile: { ...this.state.actionsByFile, [nodeId]: actions },
    });
  }

  #commitLayout(next: WorkspaceLayout) {
    this.update({
      ...next,
      lastFileId: activeFileId(this.state) ?? this.state.lastFileId,
    });
    this.#persistence.scheduleSave(next);
  }

  setLayout(layout: DockLayout) {
    const { sidebars, bottom } = this.state;
    this.#commitLayout({ layout, sidebars, bottom });
  }

  /** Moves the tab that shows to a new pane beside its own. */
  splitPane(direction: DockSplitDirection) {
    const { layout } = this.state;
    if (layout.activePanelId)
      this.setLayout(splitDockPanel(layout, layout.activePanelId, direction));
  }

  moveTool(id: SidebarTool, target: Side, index?: number) {
    const { layout, sidebars, bottom } = this.state;
    this.#commitLayout({
      layout,
      sidebars: moveTool(sidebars, id, target, index),
      bottom,
    });
  }

  selectSidebar(side: Side, id: SidebarTool | null) {
    const { layout, sidebars } = this.state;
    const current = sidebars[side];
    this.#commitLayout({
      layout,
      bottom: this.state.bottom,
      sidebars: {
        ...sidebars,
        [side]: {
          ...current,
          active: id ?? current.active,
          collapsed: id === null,
        },
      },
    });
  }

  resizeSidebars([left, , right]: number[]) {
    const { layout, sidebars } = this.state;
    this.#commitLayout({
      layout,
      bottom: this.state.bottom,
      sidebars: {
        left: resizeSidebar(sidebars.left, left),
        right: resizeSidebar(sidebars.right, right),
      },
    });
  }

  updateBottom(changes: Partial<BottomPanel>) {
    const { layout, sidebars, bottom } = this.state;
    this.#commitLayout({ layout, sidebars, bottom: { ...bottom, ...changes } });
  }

  openBottomPanel(tab = this.state.bottom.tab) {
    if (this.state.compact) {
      this.update({
        mobilePage: "problems",
        bottom: { ...this.state.bottom, tab },
      });
    } else this.updateBottom({ open: true, tab });
  }

  openToolPanel(id: SidebarTool) {
    const { compact, sidebars } = this.state;
    if (compact) this.update({ mobilePage: id === "project" ? "files" : id });
    else this.selectSidebar(sidebarFor(sidebars, id), id);
  }

  dragToolPanel(id: SidebarTool, event: PointerEvent, el: HTMLElement) {
    startDockPanelDrag(el, toolPanel(id), event);
  }

  openFile(id: string, keep = false, groupId?: string) {
    const node = this.node(id);
    if (!node || node.kind === "folder") return;
    const panel = filePanel({ id: node.id, path: node.path, kind: node.kind });
    const options = groupId
      ? { groupId, position: "center" as const }
      : documentTarget(this.state.layout);
    const next = keep
      ? addDockPanel(this.state.layout, panel, options)
      : previewDockPanel(this.state.layout, panel, options);
    this.setLayout(next);
    this.update({ mobilePage: "editor", fileSelection: [id] });
  }

  keepFile(id: string) {
    this.setLayout(keepDockPanel(this.state.layout, id));
  }

  dragFile(node: WorkspaceNode, event: PointerEvent, el: HTMLElement) {
    if (node.kind === "folder") return;
    startDockPanelDrag(
      el,
      filePanel({ id: node.id, path: node.path, kind: node.kind }),
      event,
    );
  }

  previewSource(id: string) {
    const node = this.node(id);
    if (!node || node.kind === "folder") return;
    const panel = previewPanel({
      id: node.id,
      path: node.path,
      kind: node.kind,
    });
    this.setLayout(
      addDockPanel(this.state.layout, panel, { position: "right" }),
    );
  }

  /** Shows what changed since the last commit in one file, or in all. */
  openDiff(path?: string) {
    const { compact, layout } = this.state;
    const beside = findDockGroupByPanel(layout.root, this.currentFileId ?? "");
    let next = layout;
    for (const { id, component } of Object.values(layout.panels))
      if (component === "diff") next = removeDockPanel(next, id);
    const target = beside ? { groupId: beside.id } : documentTarget(next);
    this.setLayout(addDockPanel(next, diffPanel(path), target));
    if (compact) this.update({ mobilePage: "diff" });
  }

  openOutput(path: string, keep = false) {
    const { layout } = this.state;
    if (path === pdfPathOf(this.project)) return this.showPdf(true);
    const open = keep ? addDockPanel : previewDockPanel;
    this.setLayout(open(layout, outputPanel(path), documentTarget(layout)));
  }

  /** Shows the PDF beside its source, which stays the active pane unless `focus` is set. */
  showPdf(focus = false) {
    const { layout } = this.state;
    const { activeGroupId, activePanelId } = layout;
    const next = addDockPanel(
      layout,
      outputPanel(pdfPathOf(this.project)),
      findDockEmpty(layout.root)
        ? {}
        : { groupId: activeGroupId ?? undefined, position: "right", size: 46 },
    );
    const keepsActive =
      !focus && findDockGroup(next.root, activeGroupId ?? "") !== undefined;
    this.setLayout(
      keepsActive ? { ...next, activeGroupId, activePanelId } : next,
    );
  }

  dragOutput(path: string, event: PointerEvent, el: HTMLElement) {
    startDockPanelDrag(el, outputPanel(path), event);
  }

  renamePanelTitle(id: string, path: string) {
    let next = setDockPanelTitle(this.state.layout, id, path);
    next = setDockPanelTitle(next, `preview:${id}`, `Preview ${path}`);
    this.setLayout(next);
  }

  /** Closes the panel if it shows `tab`, and opens it there otherwise. */
  toggleBottomPanel(tab = this.state.bottom.tab) {
    const { bottom } = this.state;
    if (bottom.open && tab === bottom.tab) this.updateBottom({ open: false });
    else this.openBottomPanel(tab);
  }

  revealSource(path: string, line: number) {
    const node = this.project.nodes.find(
      (n) => n.path === path && n.kind === "text",
    );
    if (!node) return;
    this.openFile(node.id, true);
    this.#revealSeq += 1;
    this.update({
      reveal: { nodeId: node.id, line, seq: this.#revealSeq },
    });
  }

  startReviewDraft(
    kind: "comment" | "suggestion",
    node: WorkspaceNode,
    range: SourceSelectionRange,
  ) {
    this.update({
      draftReview: {
        ...createAnchor(range.source, range.from, range.to),
        kind,
        nodeId: node.id,
      },
    });
    this.openToolPanel("review");
  }

  get #agentThreadKey() {
    return `texfolia:agent-thread:${this.userId}:${this.projectId}`;
  }

  #savedAgentThread() {
    try {
      return localStorage.getItem(this.#agentThreadKey);
    } catch {
      return null;
    }
  }

  selectAgentThread(threadId: string = crypto.randomUUID()) {
    this.update({ agentThreadId: threadId });
    try {
      localStorage.setItem(this.#agentThreadKey, threadId);
    } catch {
      return;
    }
  }

  /** Adds to the next message to the agent, which the person still sends. */
  askAgent(about: AgentContext) {
    const { agentContext } = this.state;
    const known = agentContext.some(
      (item) =>
        contextLabel(item) === contextLabel(about) &&
        item.problem?.message === about.problem?.message,
    );
    if (!known) this.update({ agentContext: [...agentContext, about] });
    this.openToolPanel("agent");
  }

  setPeople(people: Person[]) {
    // A tab that has just reconnected can still have its old connection.
    const tabs = new Map(people.map((person) => [person.clientId, person]));
    tabs.delete(this.clientId);
    const { followingId } = this.state;
    this.update({
      collaborators: [...tabs.values()],
      followingId: followingId && tabs.has(followingId) ? followingId : null,
    });
  }

  toggleFollow(clientId: string) {
    const { followingId } = this.state;
    this.update({ followingId: followingId === clientId ? null : clientId });
  }

  stopFollowing() {
    if (this.state.followingId) this.update({ followingId: null });
  }

  setDiagnostics(path: string, diagnostics: EditorDiagnostic[]) {
    this.update({
      diagnosticsByPath: {
        ...this.state.diagnosticsByPath,
        [path]: diagnostics,
      },
    });
  }
}
