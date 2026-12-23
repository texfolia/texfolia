import type { EditorDiagnostic } from "#lib/components/editor/code-editor.svelte";
import type { EditorActions } from "#lib/components/editor/editor-actions.ts";
import {
  addDockPanel,
  type DockLayout,
  type DockPanel,
  findDockGroupByPanel,
  keepDockPanel,
  listDockGroups,
  type OpenDockPanelOptions,
  previewDockPanel,
  setDockPanelTitle,
  startDockPanelDrag,
  toggleDockPanel,
} from "#lib/components/ui/dock/index.ts";
import {
  emptyAnalysis,
  type LatexAnalysis,
} from "#lib/editor/latex/analysis/analysis.ts";
import type { OutlineEntry } from "#lib/editor/latex/analysis/outline.ts";
import type { SourceSelectionRange } from "#lib/editor/source-annotations.ts";
import { createAnchor, type TextAnchor } from "#lib/review/anchor.ts";
import type { Settings } from "#lib/settings/settings.schema.ts";

import { createDockLayoutPersistence } from "./dock-layout-storage";
import {
  defaultProjectDockLayout,
  filePanel,
  isToolPanelId,
  outputPanel,
  previewPanel,
  toolPanel,
  type ToolPanelId,
  toolPanels,
} from "./dock-layout.ts";
import { projectSource } from "./sources.remote.ts";
import { projectWorkspace } from "./workspace.remote.ts";

type ProjectWorkspace = Awaited<ReturnType<typeof projectWorkspace>>;
export type WorkspaceNode = ProjectWorkspace["nodes"][number];
type DockFileRef = { id: string; path: string; kind: "text" | "binary" };

/** Text the editor holds for a file, on top of the saved revision it started from. */
type SourceBuffer = {
  text: string;
  objectKey: string | null;
  dirty: boolean;
};

export type MobilePage =
  | Exclude<ToolPanelId, "project" | "settings">
  | "files"
  | "editor"
  | "pdf"
  | "problems";

export type WorkspaceCollaborator = {
  id?: string;
  name: string;
  color: string;
  filePath?: string;
  line?: number;
};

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

function toolTarget(layout: DockLayout, id: ToolPanelId): OpenDockPanelOptions {
  const spec = toolPanels[id];
  if (spec.position === "center") return documentTarget(layout);
  const groups = listDockGroups(layout.root);
  const sameSide = groups.find((g) =>
    g.tabs.some(
      (tabId) =>
        isToolPanelId(tabId) && toolPanels[tabId].position === spec.position,
    ),
  );
  if (sameSide) {
    return { groupId: sameSide.id, position: "center" };
  }
  const anchor = spec.position === "left" ? groups[0] : groups.at(-1);
  if (anchor) {
    return {
      groupId: anchor.id,
      position: spec.position,
      size: spec.size,
    };
  }
  return { position: "center" };
}

export interface WorkspaceData {
  projectId: string;
  userId: string;
  userName: string;
  collaborative: boolean;
  settings: Settings;
  workspace: ProjectWorkspace;
  mainSource?: { nodeId: string; objectKey: string | null; text: string };
}

export class ProjectWorkspaceState {
  readonly projectId: string;
  readonly userId: string;
  readonly userName: string;
  readonly collaborative: boolean;
  readonly settings = $derived.by(() => this.data().settings);

  readonly query = $derived.by(() => projectWorkspace(this.projectId));
  readonly #project = $derived.by(
    () => this.query.current ?? this.data().workspace,
  );
  readonly projectName = $derived(this.#project.projectName);
  readonly mainFile = $derived(this.#project.mainFile);
  readonly engine = $derived(this.#project.engine);
  readonly canWrite = $derived(this.#project.canWrite);
  readonly canReview = $derived(this.#project.canReview);
  readonly canManage = $derived(this.#project.canManage);
  readonly gitBranch = $derived(this.#project.gitBranch);
  readonly nodes = $derived(this.#project.nodes);
  readonly builds = $derived(this.#project.builds);
  readonly filesById = $derived(new Map(this.nodes.map((n) => [n.id, n])));

  /** SvelteKit evicts a query once its object is collected, so these are held. */
  readonly #sources = $derived(
    new Map(
      this.nodes.flatMap(({ id: nodeId, kind, objectKey }) =>
        kind === "text" && objectKey
          ? [
              [
                nodeId,
                projectSource({ projectId: this.projectId, nodeId, objectKey }),
              ] as const,
            ]
          : [],
      ),
    ),
  );

  buffers = $state.raw<Record<string, SourceBuffer>>({});
  readonly hasUnsavedEdits = $derived(
    Object.values(this.buffers).some((buffer) => buffer.dirty),
  );

  layout = $state<DockLayout>(defaultProjectDockLayout([], null));
  compact = $state(false);
  mobilePage = $state<MobilePage>("editor");

  bottomOpen = $state(false);
  bottomTab = $state<"problems" | "output">("problems");
  commandPaletteOpen = $state(false);
  shareDialogOpen = $state(false);
  settingsDialogOpen = $state(false);
  createEntryRequest = $state<{
    kind: "text" | "folder";
    groupId?: string;
  } | null>(null);

  #actionsByFile = $state.raw<Record<string, EditorActions | null>>({});
  #lastFileId = $state<string | null>(null);
  cursor = $state<{ line: number; col: number } | null>(null);
  fileSelection = $state<string[]>([]);
  diagnosticsByPath = $state<Record<string, EditorDiagnostic[]>>({});
  collaborators = $state<WorkspaceCollaborator[]>([]);
  followingName = $state<string | null>(null);

  pendingSave = $state.raw<Promise<boolean> | null>(null);
  readonly saving = $derived(this.pendingSave !== null);
  compiling = $state(false);
  idleCompile: ReturnType<typeof setTimeout> | undefined;
  statusText = $state("Ready");

  reveal = $state<{ nodeId: string; line: number; seq: number } | null>(null);
  synctexTarget = $state<{
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  draftReview = $state<DraftReview | null>(null);
  selectedAnnotationId = $state<string | null>(null);
  agentThreadId = $state<string>(crypto.randomUUID());

  #persistence: ReturnType<typeof createDockLayoutPersistence>;
  #revealSeq = 0;

  constructor(private readonly data: () => WorkspaceData) {
    const { projectId, userId, userName, collaborative, mainSource } = data();
    this.projectId = projectId;
    this.userId = userId;
    this.userName = userName;
    this.collaborative = collaborative;
    if (mainSource)
      this.buffers = {
        [mainSource.nodeId]: {
          text: mainSource.text,
          objectKey: mainSource.objectKey,
          dirty: false,
        },
      };
    this.#persistence = createDockLayoutPersistence({ userId, projectId });
    this.layout = this.#defaultLayout();
  }

  #defaultLayout() {
    return defaultProjectDockLayout(this.fileRefs(), this.mainNode?.id ?? null);
  }

  hydrateBrowser() {
    this.layout = this.#persistence.restore(
      {
        filesById: new Map(this.fileRefs().map((file) => [file.id, file])),
        outputPaths: new Set(this.outputPaths),
        isToolPanelAllowed: (id) => id !== "settings",
      },
      () => this.#defaultLayout(),
    );
    this.selectAgentThread(
      localStorage.getItem(this.#agentThreadKey) ?? this.agentThreadId,
    );

    const query = window.matchMedia("(width < 48rem)");
    const syncCompact = () => {
      this.compact = query.matches;
    };
    syncCompact();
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

  fileRefs(): DockFileRef[] {
    return this.nodes
      .filter(
        (n): n is WorkspaceNode & { kind: "text" | "binary" } =>
          n.kind !== "folder",
      )
      .map((n) => ({ id: n.id, path: n.path, kind: n.kind }));
  }

  get mainNode(): WorkspaceNode | null {
    return (
      this.nodes.find((n) => n.path === this.mainFile) ??
      this.nodes.find((n) => n.kind === "text") ??
      null
    );
  }

  /** The newest text of a file, or undefined while its saved revision loads. */
  text(nodeId: string): string | undefined {
    const node = this.filesById.get(nodeId);
    if (node?.kind !== "text") return;
    return (
      this.#bufferedText(node) ??
      this.#sources.get(nodeId)?.current ??
      this.buffers[nodeId]?.text
    );
  }

  /** Like `text`, for event handlers, which cannot subscribe to a query. */
  async loadText(node: WorkspaceNode) {
    return this.#bufferedText(node) ?? (await this.#sources.get(node.id)) ?? "";
  }

  #bufferedText({ id, objectKey }: WorkspaceNode) {
    if (!objectKey) return this.buffers[id]?.text ?? "";
    const buffer = this.buffers[id];
    if (buffer && (buffer.dirty || buffer.objectKey === objectKey))
      return buffer.text;
  }

  edit(nodeId: string, text: string, isLocal: boolean) {
    const buffer = this.buffers[nodeId];
    if (buffer?.text === text) return;
    const dirty = isLocal || (buffer?.dirty ?? false);
    this.buffers = {
      ...this.buffers,
      [nodeId]: {
        text,
        dirty,
        objectKey: buffer?.dirty
          ? buffer.objectKey
          : (this.filesById.get(nodeId)?.objectKey ?? null),
      },
    };
  }

  get activePanel(): DockPanel | null {
    if (!this.layout.activePanelId) return null;
    return this.layout.panels[this.layout.activePanelId] ?? null;
  }

  get activeFileNode(): WorkspaceNode | null {
    const panel = this.activePanel;
    if (!panel || panel.component !== "editor") return null;
    return this.filesById.get(panel.id) ?? null;
  }

  /**
   * What commands do to the file being edited. A focused tool panel, such as
   * Symbols, acts on the file that was active before it.
   */
  get editorActions(): EditorActions | null {
    const id =
      this.activeFileNode?.id ?? this.#lastFileId ?? this.mainNode?.id ?? "";
    return this.#actionsByFile[id] ?? null;
  }

  registerEditorActions(nodeId: string, actions: EditorActions | null) {
    this.#actionsByFile = { ...this.#actionsByFile, [nodeId]: actions };
  }

  get activeBuild() {
    return this.builds.find(
      ({ stale, status }) =>
        !stale && (status === "succeeded" || status === "failed"),
    );
  }

  /** The last good PDF stays visible when a later compile fails. */
  get previewBuild() {
    return this.builds.find(
      ({ stale, status }) => !stale && status === "succeeded",
    );
  }

  get pdfPath() {
    return this.mainFile.replace(/\.tex$/i, ".pdf");
  }

  get outputPaths(): string[] {
    return this.previewBuild ? [this.pdfPath] : [];
  }

  analysis = $state.raw<LatexAnalysis>(emptyAnalysis);
  outline = $state.raw<OutlineEntry[]>([]);

  get allProblems() {
    const list: (EditorDiagnostic & { path: string })[] = [];
    for (const [path, diags] of Object.entries(this.diagnosticsByPath)) {
      for (const d of diags) list.push({ ...d, path });
    }
    return list;
  }

  get errorCount(): number {
    return this.allProblems.filter((d) => d.severity === "error").length;
  }

  get warningCount(): number {
    return this.allProblems.filter((d) => d.severity === "warning").length;
  }

  get followingCollaborator(): WorkspaceCollaborator | null {
    if (!this.followingName) return null;
    return (
      this.collaborators.find((c) => c.name === this.followingName) ?? null
    );
  }

  setLayout(next: DockLayout) {
    this.#lastFileId = this.activeFileNode?.id ?? this.#lastFileId;
    this.layout = next;
    this.#persistence.scheduleSave(next);
  }

  isToolPanelOpen(id: ToolPanelId): boolean {
    return Boolean(findDockGroupByPanel(this.layout.root, id));
  }

  isToolPanelActive(id: ToolPanelId): boolean {
    return this.layout.activePanelId === id;
  }

  setCursor(line: number, col: number) {
    this.cursor = { line, col };
  }

  openBottomPanel(tab?: "problems" | "output") {
    if (tab) this.bottomTab = tab;
    this.bottomOpen = true;
  }

  openToolPanel(id: ToolPanelId, groupId?: string) {
    if (this.compact) {
      if (id !== "settings") this.mobilePage = id === "project" ? "files" : id;
      return;
    }
    const options = groupId
      ? { groupId, position: "center" as const }
      : toolTarget(this.layout, id);
    this.setLayout(addDockPanel(this.layout, toolPanel(id), options));
  }

  toggleToolPanel(id: ToolPanelId) {
    const options = toolTarget(this.layout, id);
    this.setLayout(toggleDockPanel(this.layout, toolPanel(id), options));
  }

  dragToolPanel(id: ToolPanelId, event: PointerEvent, el: HTMLElement) {
    startDockPanelDrag(el, toolPanel(id), event);
  }

  openFile(id: string, keep = false, groupId?: string) {
    const node = this.filesById.get(id);
    if (!node || node.kind === "folder") return;
    this.mobilePage = "editor";
    const panel = filePanel({ id: node.id, path: node.path, kind: node.kind });
    const options = groupId
      ? { groupId, position: "center" as const }
      : documentTarget(this.layout);
    const next = keep
      ? addDockPanel(this.layout, panel, options)
      : previewDockPanel(this.layout, panel, options);
    this.setLayout(next);
    this.fileSelection = [id];
  }

  keepFile(id: string) {
    this.setLayout(keepDockPanel(this.layout, id));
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
    const node = this.filesById.get(id);
    if (!node || node.kind === "folder") return;
    const panel = previewPanel({
      id: node.id,
      path: node.path,
      kind: node.kind,
    });
    this.setLayout(addDockPanel(this.layout, panel, { position: "right" }));
  }

  openOutput(path: string, keep = false) {
    const panel = outputPanel(path);
    const docTarget = documentTarget(this.layout);
    const options: OpenDockPanelOptions = {
      groupId: docTarget.groupId,
      position: "right",
      size: 46,
    };
    const existing = findDockGroupByPanel(this.layout.root, panel.id);
    if (existing) {
      this.setLayout(
        addDockPanel(this.layout, panel, { groupId: existing.id }),
      );
      return;
    }
    const next = keep
      ? addDockPanel(this.layout, panel, options)
      : previewDockPanel(this.layout, panel, options);
    this.setLayout(next);
  }

  dragOutput(path: string, event: PointerEvent, el: HTMLElement) {
    startDockPanelDrag(el, outputPanel(path), event);
  }

  renamePanelTitle(id: string, path: string) {
    let next = setDockPanelTitle(this.layout, id, path);
    next = setDockPanelTitle(next, `preview:${id}`, `Preview ${path}`);
    this.setLayout(next);
  }

  toggleBottomPanel(tab?: "problems" | "output") {
    if (tab && (!this.bottomOpen || this.bottomTab !== tab)) {
      this.bottomTab = tab;
      this.bottomOpen = true;
    } else {
      this.bottomOpen = !this.bottomOpen;
    }
  }

  setBottomOpen(open: boolean) {
    this.bottomOpen = open;
  }

  revealSource(path: string, line: number) {
    const node = this.nodes.find((n) => n.path === path && n.kind === "text");
    if (!node) return;
    this.openFile(node.id, true);
    this.#revealSeq += 1;
    this.reveal = { nodeId: node.id, line, seq: this.#revealSeq };
  }

  startReviewDraft(
    kind: "comment" | "suggestion",
    node: WorkspaceNode,
    range: SourceSelectionRange,
  ) {
    this.draftReview = {
      ...createAnchor(range.source, range.from, range.to),
      kind,
      nodeId: node.id,
    };
    this.openToolPanel("review");
  }

  get #agentThreadKey() {
    return `texfolia:agent-thread:${this.userId}:${this.projectId}`;
  }

  selectAgentThread(threadId: string = crypto.randomUUID()) {
    this.agentThreadId = threadId;
    localStorage.setItem(this.#agentThreadKey, threadId);
  }

  toggleFollow(name: string) {
    this.followingName = this.followingName === name ? null : name;
  }

  stopFollowing() {
    this.followingName = null;
  }

  setDiagnostics(path: string, diags: EditorDiagnostic[]) {
    this.diagnosticsByPath = { ...this.diagnosticsByPath, [path]: diags };
  }
}
