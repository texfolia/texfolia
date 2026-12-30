import { hashKey, type QueryClient } from "@tanstack/react-query";
import { Store } from "@tanstack/react-store";
import type { Config } from "@texfolia/latex";
import type { SyncTex } from "@texfolia/synctex";

import type { EditorDiagnostic } from "#components/editor/code-editor.tsx";
import { startDockPanelDrag } from "#components/ui/dock/dock-primitive.ts";
import {
  findDockGroupByPanel,
  listDockGroups,
} from "#components/ui/dock/layout.ts";
import {
  addDockPanel,
  keepDockPanel,
  previewDockPanel,
  removeDockPanel,
  setDockPanelTitle,
} from "#components/ui/dock/operations.ts";
import type {
  DockLayout,
  OpenDockPanelOptions,
} from "#components/ui/dock/types.ts";
import type { CollabSession } from "#lib/editor/collab-session.ts";
import {
  emptyAnalysis,
  type LatexAnalysis,
} from "#lib/editor/latex/analysis/analysis.ts";
import type { OutlineEntry } from "#lib/editor/latex/analysis/outline.ts";
import type { Person } from "#lib/editor/protocol.ts";
import type { SourceSelectionRange } from "#lib/editor/source-annotations.ts";
import type { EditorActions } from "#lib/projects/commands.ts";
import { createAnchor, type TextAnchor } from "#lib/review/anchor.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

import { type AgentContext, contextLabel } from "./agent-context.ts";
import { createDockLayoutPersistence } from "./dock-layout-storage.ts";
import {
  defaultProjectDockLayout,
  diffPanel,
  filePanel,
  isToolPanelId,
  outputPanel,
  previewPanel,
  toolPanel,
  type ToolPanelId,
} from "./dock-layout.ts";
import { readProjectSources } from "./files.functions.ts";
import {
  type BottomPanel,
  defaultBottom,
  defaultSidebars,
  moveToBottom,
  moveTool,
  reconcileSidebars,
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

function documentTarget(layout: DockLayout): OpenDockPanelOptions {
  const groups = listDockGroups(layout.root);
  const active = groups.find((g) => g.id === layout.activeGroupId);
  if (active?.tabs.some((id) => !isToolPanelId(id))) {
    return { groupId: active.id, position: "center" };
  }
  const docGroup = groups.find((g) => g.tabs.some((id) => !isToolPanelId(id)));
  if (docGroup) return { groupId: docGroup.id, position: "center" };
  if (groups[0]) return { groupId: groups[0].id, position: "left" };
  return { position: "center" };
}

export type Cursor = { line: number; col: number; selected: number };

interface WorkspaceState extends WorkspaceLayout {
  compact: boolean;
  mobilePage: MobilePage;
  commandPaletteOpen: boolean;
  shareDialogOpen: boolean;
  settingsDialogOpen: boolean;
  createEntryRequest: {
    kind: "text" | "folder";
    parentId?: string | null;
    groupId?: string;
  } | null;
  /** What commands can do in each open editor. */
  actionsByFile: Record<string, EditorActions | null>;
  /** The file that was active before a tool panel took focus. */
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
interface SourceText {
  text: string;
  open: boolean;
}

/** Enough to stay well inside a Worker's memory in one request. */
const maxSourcesPerRequest = 50;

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

  /** Documents that are open here, connected to their live text. */
  readonly sessions = new Set<CollabSession>();
  pendingSave: Promise<boolean> | null = null;
  editedSinceBuild = false;
  idleCompile: ReturnType<typeof setTimeout> | undefined;
  /** Links the PDF that shows to its source. It can take hundreds of megabytes. */
  synctex: { url: string; map: Promise<SyncTex | undefined> } | null = null;

  readonly #queryClient: QueryClient;
  readonly #persistence: ReturnType<typeof createDockLayoutPersistence>;
  readonly #compactQuery = globalThis.window?.matchMedia("(width < 48rem)");
  readonly #requested = new Set<string>();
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
          outputPaths: new Set(
            this.project.builds.preview ? [pdfPathOf(this.project)] : [],
          ),
          isToolPanelAllowed: (id) => id !== "settings",
        },
        () => defaultLayout(this.project),
      ),
      compact: this.#compactQuery?.matches ?? false,
      mobilePage: "editor",
      commandPaletteOpen: false,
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

    const query = this.#compactQuery;
    if (!query) return;
    const syncCompact = () => this.update({ compact: query.matches });
    query.addEventListener("change", syncCompact);

    const onPageHide = () => this.#persistence.flush();
    window.addEventListener("pagehide", onPageHide);

    return () => {
      clearTimeout(this.idleCompile);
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

  /** Loads the text of files that have not been read yet. */
  async loadMissingTexts() {
    const missing = this.project.nodes.flatMap(({ id, kind }) =>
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
    for (let from = 0; from < nodeIds.length; from += maxSourcesPerRequest) {
      const sources = await readProjectSources({
        data: {
          projectId: this.projectId,
          nodeIds: nodeIds.slice(from, from + maxSourcesPerRequest),
        },
      });
      this.texts.setState((texts) => {
        const next = { ...texts };
        for (const { nodeId, text } of sources)
          if (!next[nodeId]?.open) next[nodeId] = { text, open: false };
        return next;
      });
    }
  }

  edit(nodeId: string, text: string, isLocal: boolean) {
    const known = this.texts.state[nodeId];
    if (known?.open && known.text === text) return;
    this.texts.setState((texts) => ({
      ...texts,
      [nodeId]: { text, open: true },
    }));
    if (isLocal) this.editedSinceBuild = true;
  }

  setCursor(nodeId: string, cursor: Cursor) {
    this.update({
      cursorByFile: { ...this.state.cursorByFile, [nodeId]: cursor },
    });
  }

  setUnsaved(nodeId: string, isUnsaved: boolean) {
    if (this.state.unsaved.has(nodeId) === isUnsaved) return;
    const unsaved = new Set(this.state.unsaved);
    if (isUnsaved) unsaved.add(nodeId);
    else unsaved.delete(nodeId);
    this.update({ unsaved });
  }

  /** Follows the server's copy of a file again once its editor has closed. */
  async release(nodeId: string, session: CollabSession) {
    await session.close();
    this.sessions.delete(session);
    if ([...this.sessions].some(({ provider }) => provider.roomname === nodeId))
      return;
    this.setUnsaved(nodeId, false);
    this.texts.setState((texts) => {
      const known = texts[nodeId];
      return known ? { ...texts, [nodeId]: { ...known, open: false } } : texts;
    });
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

  /** The file being edited. A focused tool panel, such as Symbols, keeps it. */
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
    this.#commitLayout({
      layout,
      sidebars: reconcileSidebars(this.state.sidebars, layout),
      bottom: layout.panels.problems
        ? { ...this.state.bottom, display: "moved" }
        : this.state.bottom,
    });
  }

  moveTool(id: SidebarTool, target: Side | "center", index?: number) {
    this.#commitLayout(moveTool(this.state, id, target, index));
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

  returnToBottom() {
    this.#commitLayout(moveToBottom(this.state));
  }

  openBottomPanel(tab = this.state.bottom.tab) {
    if (this.state.compact) {
      this.update({
        mobilePage: "problems",
        bottom: { ...this.state.bottom, tab },
      });
    } else if (this.state.bottom.display === "moved") {
      this.updateBottom({ tab });
      this.openToolPanel("problems");
    } else this.updateBottom({ display: "open", tab });
  }

  openToolPanel(id: ToolPanelId, groupId?: string) {
    if (id === "settings") return;
    const { compact, layout, sidebars } = this.state;
    if (compact) {
      this.update({ mobilePage: id === "project" ? "files" : id });
      return;
    }
    const side = sidebarFor(sidebars, id);
    if (!groupId && side) this.selectSidebar(side, id);
    else this.setLayout(addDockPanel(layout, toolPanel(id), { groupId }));
  }

  dragToolPanel(id: ToolPanelId, event: PointerEvent, el: HTMLElement) {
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
    const panel = outputPanel(path);
    const docTarget = documentTarget(this.state.layout);
    const options: OpenDockPanelOptions = {
      groupId: docTarget.groupId,
      position: "right",
      size: 46,
    };
    const existing = findDockGroupByPanel(this.state.layout.root, panel.id);
    if (existing) {
      this.setLayout(
        addDockPanel(this.state.layout, panel, { groupId: existing.id }),
      );
      return;
    }
    const next = keep
      ? addDockPanel(this.state.layout, panel, options)
      : previewDockPanel(this.state.layout, panel, options);
    this.setLayout(next);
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
    const { layout, sidebars, bottom } = this.state;
    const side = sidebarFor(sidebars, "problems");
    if (tab !== bottom.tab) this.openBottomPanel(tab);
    else if (bottom.display === "open")
      this.updateBottom({ display: "closed" });
    else if (
      side &&
      !sidebars[side].collapsed &&
      sidebars[side].active === "problems"
    )
      this.selectSidebar(side, null);
    else if (layout.activePanelId === "problems")
      this.setLayout(removeDockPanel(layout, "problems"));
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
