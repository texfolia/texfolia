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
  defaultProjectDockLayout,
  filePanel,
  isToolPanelId,
  outputPanel,
  previewPanel,
  toolPanel,
  type ToolPanelId,
  toolPanels,
} from "./dock-layout.ts";

type DockFileRef = { id: string; path: string; kind: "text" | "binary" };
import type { EditorDiagnostic } from "#lib/components/editor/code-editor.svelte";
import type { EditorActions } from "#lib/components/editor/editor-actions.ts";
import {
  analyzeProject,
  emptyAnalysis,
  type FileSymbols,
  type LatexAnalysis,
  scanFile,
} from "#lib/editor/latex/analysis/analysis.ts";
import { projectOutline } from "#lib/editor/latex/analysis/outline.ts";
import type { SourceSelectionRange } from "#lib/editor/source-annotations.ts";

import { createDockLayoutPersistence } from "./dock-layout-storage";

export type WorkspaceNode = {
  id: string;
  parentId: string | null;
  name: string;
  path: string;
  kind: "folder" | "text" | "binary";
  content?: string | null;
  sizeBytes?: number;
  objectKey?: string | null;
};

export type WorkspaceBuild = {
  id: string;
  status: string;
  engine: string;
  exitCode?: number | null;
  durationMs?: number | null;
  log?: string | null;
  pdfPath?: string | null;
  synctexPath?: string | null;
  artifacts?: { path: string }[];
  createdAt: string | Date;
};

export type WorkspaceCollaborator = {
  id?: string;
  name: string;
  color: string;
  filePath?: string;
  line?: number;
};

export type DraftReview = {
  kind: "comment" | "suggestion";
  nodeId: string;
  path: string;
  line: number;
  endLine: number;
  from: number;
  to: number;
  quote: string;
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

export class ProjectWorkspaceState {
  projectId: string;
  userId: string;
  projectName = $state("");
  mainFile = $state("main.tex");
  engine = $state("pdflatex");
  canWrite = $state(true);
  canReview = $state(true);
  canManage = $state(false);

  nodes = $state<WorkspaceNode[]>([]);
  contents = $state<Record<string, string>>({});
  dirtyIds = $state<Record<string, boolean>>({});
  revisions = $state<Record<string, string | null>>({});
  builds = $state<WorkspaceBuild[]>([]);
  activeBuildId = $state<string | null>(null);
  gitBranch = $state<string | null>(null);

  layout = $state<DockLayout>(defaultProjectDockLayout([], null));
  compact = $state(false);
  mobileSidebarOpen = $state(false);

  bottomOpen = $state(false);
  bottomTab = $state<"problems" | "output">("problems");
  commandPaletteOpen = $state(false);
  shareDialogOpen = $state(false);
  settingsDialogOpen = $state(false);
  createEntryRequest = $state<{
    kind: "text" | "folder";
    groupId?: string;
  } | null>(null);

  editorActions = $state<EditorActions | null>(null);
  cursor = $state<{ line: number; col: number } | null>(null);
  fileSelection = $state<string[]>([]);
  diagnosticsByPath = $state<Record<string, EditorDiagnostic[]>>({});
  collaborators = $state<WorkspaceCollaborator[]>([]);
  followingName = $state<string | null>(null);

  saving = $state(false);
  compiling = $state(false);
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
  activeAgentThreadId = $state<string | null>(null);

  #persistence: ReturnType<typeof createDockLayoutPersistence>;
  #revealSeq = 0;

  constructor(init: {
    projectId: string;
    userId: string;
    projectName: string;
    mainFile: string;
    engine: string;
    canWrite: boolean;
    canReview: boolean;
    canManage: boolean;
    nodes: WorkspaceNode[];
    contents: Record<string, string>;
    builds: WorkspaceBuild[];
    gitBranch?: string | null;
  }) {
    this.projectId = init.projectId;
    this.userId = init.userId;
    this.projectName = init.projectName;
    this.mainFile = init.mainFile;
    this.engine = init.engine;
    this.canWrite = init.canWrite;
    this.canReview = init.canReview;
    this.canManage = init.canManage;
    this.nodes = init.nodes;
    this.contents = { ...init.contents };
    this.revisions = Object.fromEntries(
      init.nodes
        .filter(
          (node) => node.id in init.contents && node.objectKey !== undefined,
        )
        .map((node) => [node.id, node.objectKey ?? null]),
    );
    this.builds = init.builds;
    this.activeBuildId = init.builds[0]?.id ?? null;
    this.gitBranch = init.gitBranch ?? null;

    this.#persistence = createDockLayoutPersistence({
      userId: init.userId,
      projectId: init.projectId,
    });

    const files = this.fileRefs();
    const mainNode = this.nodes.find((n) => n.path === this.mainFile);
    const fallback = defaultProjectDockLayout(files, mainNode?.id ?? null);
    this.layout = fallback;
  }

  hydrateBrowser() {
    const files = this.fileRefs();
    const filesById = new Map(files.map((f) => [f.id, f]));
    const mainNode = this.nodes.find((n) => n.path === this.mainFile);
    const fallback = defaultProjectDockLayout(files, mainNode?.id ?? null);
    const outputPaths = new Set(this.outputPaths);
    const restored = this.#persistence.restore(
      {
        filesById,
        outputPaths,
        isToolPanelAllowed: (id) => id !== "settings",
      },
      () => fallback,
    );
    this.layout = restored;

    const query = window.matchMedia("(width < 48rem)");
    const syncCompact = () => {
      this.compact = query.matches;
    };
    syncCompact();
    query.addEventListener("change", syncCompact);

    const onPageHide = () => this.#persistence.flush();
    window.addEventListener("pagehide", onPageHide);

    return () => {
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

  get filesById(): Map<string, WorkspaceNode> {
    return new Map(this.nodes.map((n) => [n.id, n]));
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

  get activeBuild(): WorkspaceBuild | null {
    return (
      this.builds.find((b) => b.id === this.activeBuildId) ??
      this.builds[0] ??
      null
    );
  }

  get lastSucceededBuild(): WorkspaceBuild | null {
    return (
      this.builds.find((b) => b.status === "succeeded" && Boolean(b.pdfPath)) ??
      null
    );
  }

  /**
   * Keeps the last good PDF visible when the latest save or compile fails,
   * while `activeBuild` still surfaces the latest build's logs & diagnostics.
   */
  get previewBuild(): WorkspaceBuild | null {
    const active = this.activeBuild;
    if (active && active.status === "succeeded" && active.pdfPath) {
      return active;
    }
    return this.lastSucceededBuild;
  }

  get outputPaths(): string[] {
    const b = this.previewBuild ?? this.activeBuild;
    if (!b) return [];
    const set = new Set<string>();
    if (b.pdfPath) set.add(b.pdfPath);
    if (b.artifacts) {
      for (const a of b.artifacts) set.add(a.path);
    }
    return [...set];
  }

  get analysis(): LatexAnalysis {
    const symbolsByPath = new Map<string, FileSymbols>();
    const allPaths = new Set<string>();
    for (const node of this.nodes) {
      if (node.kind === "folder") continue;
      allPaths.add(node.path);
      if (node.kind === "text") {
        const text = this.contents[node.id] ?? node.content ?? "";
        symbolsByPath.set(node.path, scanFile(node.path, text));
      }
    }
    if (symbolsByPath.size === 0) return emptyAnalysis;
    try {
      return analyzeProject(symbolsByPath, [...allPaths], {});
    } catch {
      return emptyAnalysis;
    }
  }

  get outline() {
    const map = new Map<string, string>();
    for (const node of this.nodes) {
      if (node.kind === "text") {
        map.set(node.path, this.contents[node.id] ?? node.content ?? "");
      }
    }
    try {
      return projectOutline(map, this.mainFile);
    } catch {
      return [];
    }
  }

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
    const text = this.contents[node.id] ?? node.content ?? "";
    const before = text.slice(0, range.from);
    const line = before.split("\n").length;
    const endLine = text.slice(0, range.to).split("\n").length;
    this.draftReview = {
      kind,
      nodeId: node.id,
      path: node.path,
      line,
      endLine,
      from: range.from,
      to: range.to,
      quote: range.source.slice(range.from, range.to),
    };
    this.openToolPanel("review");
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
