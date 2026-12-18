import {
  addDockPanel,
  createEmptyDockLayout,
  normalizeDockLayout,
  previewDockPanel,
  type DockDropZone,
  type DockGroupNode,
  type DockLayout,
  type DockNode,
  type DockPanel,
  type DockSplitNode,
} from "~/components/ui/dock-primitive";
import { hasSourcePreview } from "~/lib/storage";

export const toolPanels = {
  chats: {
    shortcut: "Mod+Shift+H",
    title: "Chats",
    position: "left",
    size: 20,
  },
  agent: {
    shortcut: "Mod+Shift+A",
    title: "Agent",
    position: "left",
    size: 28,
  },
  search: {
    shortcut: "Mod+Shift+F",
    title: "Search",
    position: "right",
    size: 28,
  },
  outline: {
    shortcut: "Mod+Shift+O",
    title: "Outline",
    position: "right",
    size: 24,
  },
  git: { shortcut: "Mod+Shift+G", title: "Git", position: "right", size: 26 },
  review: {
    shortcut: "Mod+Shift+R",
    title: "Review",
    position: "right",
    size: 28,
  },
  project: {
    shortcut: "Mod+Shift+E",
    title: "Project",
    position: "right",
    size: 24,
  },
  settings: {
    shortcut: "Mod+,",
    title: "Settings",
    position: "right",
    size: 42,
  },
} as const satisfies Record<
  string,
  { title: string; position: DockDropZone; size: number; shortcut: string }
>;
export type ToolPanelId = keyof typeof toolPanels;
export const toolPanelIds = Object.keys(toolPanels).filter(isToolPanelId);

export function isToolPanelId(value: string): value is ToolPanelId {
  return Object.hasOwn(toolPanels, value);
}

export type DockProjectFile = {
  id: string;
  path: string;
  kind: "text" | "binary";
};

export function toolPanel(id: ToolPanelId): DockPanel {
  return { id, component: id, title: toolPanels[id].title };
}

export function filePanel(file: DockProjectFile, preview?: boolean): DockPanel {
  return {
    id: file.id,
    title: file.path,
    component: "editor",
    ...(preview ? { preview: true } : {}),
    params: { node: { id: file.id, name: file.path, kind: file.kind } },
  };
}

export function previewPanel(
  file: DockProjectFile,
  preview?: boolean,
): DockPanel {
  return {
    id: `preview:${file.id}`,
    component: "preview",
    title: `Preview ${file.path}`,
    ...(preview ? { preview: true } : {}),
    params: { path: file.path },
  };
}

export function outputPanel(path: string, preview?: boolean): DockPanel {
  return {
    id: `out:${path}`,
    component: "generated",
    title: path,
    ...(preview ? { preview: true } : {}),
    params: { path },
  };
}

export function defaultProjectDockLayout(
  files: readonly DockProjectFile[],
  mainFileId?: string | null,
): DockLayout {
  const first =
    (mainFileId ? files.find((file) => file.id === mainFileId) : undefined) ??
    files[0];
  const base = first
    ? previewDockPanel(createEmptyDockLayout(), filePanel(first))
    : createEmptyDockLayout();
  return addDockPanel(base, toolPanel("project"), {
    position: "right",
    size: toolPanels.project.size,
    activate: !first,
  });
}

export function projectDockLayoutPrefix(userId: string) {
  return `texfolia:dock:${userId}:`;
}

export function projectDockLayoutKey(userId: string, projectId: string) {
  return `${projectDockLayoutPrefix(userId)}${projectId}`;
}

export type DockLayoutStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

type PersistedDockPanel = {
  id: string;
  component: string;
  preview?: boolean;
};

type PersistedDockLayout = {
  version: 1;
  root: DockNode | null;
  panels: Record<string, PersistedDockPanel>;
  activeGroupId: string | null;
  activePanelId: string | null;
};

const MAX_TREE_DEPTH = 32;

function roundSize(value: number) {
  return Math.round(value * 100) / 100;
}

function serializeNode(node: DockNode): DockNode {
  if (node.type === "empty") {
    return { type: "empty", id: node.id };
  }
  if (node.type === "group") {
    return {
      type: "group",
      id: node.id,
      tabs: [...node.tabs],
      activeTab: node.activeTab,
    };
  }
  return {
    type: "split",
    id: node.id,
    orientation: node.orientation,
    children: node.children.map(serializeNode),
    sizes: node.sizes.map(roundSize),
  };
}

/**
 * Serializes lightweight dock layout metadata (structure, panel IDs, split
 * sizes, active selection) without document content, titles, or params.
 */
export function serializeDockLayout(layout: DockLayout): string | null {
  const normalized = normalizeDockLayout(layout);
  if (!normalized.root) return null;
  const panels: Record<string, PersistedDockPanel> = {};
  for (const [id, panel] of Object.entries(normalized.panels)) {
    panels[id] = panel.preview
      ? { id: panel.id, component: panel.component, preview: true }
      : { id: panel.id, component: panel.component };
  }
  const persisted: PersistedDockLayout = {
    version: 1,
    root: serializeNode(normalized.root),
    panels,
    activeGroupId: normalized.activeGroupId,
    activePanelId: normalized.activePanelId,
  };
  return JSON.stringify(persisted);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseNode(value: unknown, depth = 0): DockNode | null {
  if (depth > MAX_TREE_DEPTH || !isRecord(value)) return null;
  const id = value.id;
  if (typeof id !== "string" || id.length === 0) return null;

  if (value.type === "empty") {
    return { type: "empty", id };
  }

  if (value.type === "group") {
    if (!Array.isArray(value.tabs)) return null;
    const tabs: string[] = [];
    for (const tab of value.tabs) {
      if (typeof tab !== "string" || tab.length === 0) return null;
      tabs.push(tab);
    }
    const activeTab = value.activeTab;
    if (activeTab !== null && typeof activeTab !== "string") return null;
    const group: DockGroupNode = { type: "group", id, tabs, activeTab };
    return group;
  }

  if (value.type === "split") {
    const orientation = value.orientation;
    if (orientation !== "horizontal" && orientation !== "vertical") return null;
    if (!Array.isArray(value.children) || !Array.isArray(value.sizes)) {
      return null;
    }
    const children: DockNode[] = [];
    for (const child of value.children) {
      const parsedChild = parseNode(child, depth + 1);
      if (!parsedChild) return null;
      children.push(parsedChild);
    }
    const sizes: number[] = [];
    for (const size of value.sizes) {
      if (typeof size !== "number" || !Number.isFinite(size)) return null;
      sizes.push(size);
    }
    const split: DockSplitNode = {
      type: "split",
      id,
      orientation,
      children,
      sizes,
    };
    return split;
  }

  return null;
}

function parsePersistedLayout(raw: string): PersistedDockLayout | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== 1) return null;
  if (!isRecord(parsed.panels)) return null;

  const activeGroupId = parsed.activeGroupId;
  const activePanelId = parsed.activePanelId;
  if (activeGroupId !== null && typeof activeGroupId !== "string") return null;
  if (activePanelId !== null && typeof activePanelId !== "string") return null;

  const root = parsed.root === null ? null : parseNode(parsed.root);
  if (parsed.root !== null && !root) return null;

  const panels: Record<string, PersistedDockPanel> = {};
  for (const [key, entry] of Object.entries(parsed.panels)) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id !== "string" || entry.id !== key) continue;
    if (typeof entry.component !== "string" || entry.component.length === 0) {
      continue;
    }
    if (entry.preview !== undefined && typeof entry.preview !== "boolean") {
      continue;
    }
    panels[key] = entry.preview
      ? { id: entry.id, component: entry.component, preview: true }
      : { id: entry.id, component: entry.component };
  }

  return {
    version: 1,
    root,
    panels,
    activeGroupId,
    activePanelId,
  };
}

export type RestoreDockLayoutContext = {
  filesById: ReadonlyMap<string, DockProjectFile>;
  outputPaths?: ReadonlySet<string>;
  isToolPanelAllowed?: (id: ToolPanelId) => boolean;
};

function resolvePersistedPanel(
  saved: PersistedDockPanel,
  context: RestoreDockLayoutContext,
): DockPanel | null {
  if (isToolPanelId(saved.component)) {
    if (saved.id !== saved.component) return null;
    if (
      context.isToolPanelAllowed &&
      !context.isToolPanelAllowed(saved.component)
    ) {
      return null;
    }
    return toolPanel(saved.component);
  }

  if (saved.component === "editor") {
    const file = context.filesById.get(saved.id);
    return file ? filePanel(file, saved.preview) : null;
  }

  if (saved.component === "preview") {
    if (!saved.id.startsWith("preview:")) return null;
    const fileId = saved.id.slice("preview:".length);
    const file = context.filesById.get(fileId);
    if (!file || !hasSourcePreview(file.path)) return null;
    return previewPanel(file, saved.preview);
  }

  if (saved.component === "generated") {
    if (!saved.id.startsWith("out:")) return null;
    const path = saved.id.slice("out:".length);
    if (!path || !context.outputPaths?.has(path)) return null;
    return outputPanel(path, saved.preview);
  }

  return null;
}

/**
 * Restores a persisted dock layout against the current project's files,
 * outputs, and permissions. Returns null if the data is invalid or no valid
 * panels remain.
 */
export function restoreDockLayout(
  raw: string | null | undefined,
  context: RestoreDockLayoutContext,
): DockLayout | null {
  if (!raw) return null;
  const persisted = parsePersistedLayout(raw);
  if (!persisted || !persisted.root) return null;

  const panels: Record<string, DockPanel> = {};
  for (const [key, saved] of Object.entries(persisted.panels)) {
    const resolved = resolvePersistedPanel(saved, context);
    if (resolved) panels[key] = resolved;
  }

  const normalized = normalizeDockLayout({
    version: 1,
    root: persisted.root,
    panels,
    activeGroupId: persisted.activeGroupId,
    activePanelId: persisted.activePanelId,
  });

  if (!normalized.root || Object.keys(normalized.panels).length === 0) {
    return null;
  }
  return normalized;
}

function browserStorage(): DockLayoutStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export type DockLayoutPersistenceOptions = {
  userId: string;
  projectId: string;
  storage?: DockLayoutStorage | null;
  delayMs?: number;
};

export type DockLayoutPersistence = {
  restore: (
    context: RestoreDockLayoutContext,
    fallback: () => DockLayout,
  ) => DockLayout;
  scheduleSave: (layout: DockLayout) => void;
  flush: () => void;
  dispose: () => void;
};

/**
 * Debounced localStorage persistence for one user's dock layout in one project.
 * Ignores unavailable/failing storage and flushes pending writes on dispose.
 */
export function createDockLayoutPersistence(
  options: DockLayoutPersistenceOptions,
): DockLayoutPersistence {
  const key = projectDockLayoutKey(options.userId, options.projectId);
  const delayMs = options.delayMs ?? 250;
  const resolveStorage = () =>
    options.storage === undefined ? browserStorage() : options.storage;

  let restored = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingJson: string | null | undefined;
  let lastSavedJson: string | null | undefined;

  function clearTimer() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function flush() {
    clearTimer();
    if (pendingJson === undefined) return;
    const next = pendingJson;
    pendingJson = undefined;
    if (next === lastSavedJson) return;
    const storage = resolveStorage();
    if (!storage) return;
    try {
      if (next === null) storage.removeItem(key);
      else storage.setItem(key, next);
      lastSavedJson = next;
    } catch {
      // Ignore unavailable storage or quota errors; layout stays in memory.
    }
  }

  function restore(
    context: RestoreDockLayoutContext,
    fallback: () => DockLayout,
  ): DockLayout {
    clearTimer();
    pendingJson = undefined;
    restored = true;
    let raw: string | null = null;
    const storage = resolveStorage();
    if (storage) {
      try {
        raw = storage.getItem(key);
      } catch {
        raw = null;
      }
    }
    const layout = restoreDockLayout(raw, context);
    if (layout) {
      lastSavedJson = serializeDockLayout(layout);
      return layout;
    }
    lastSavedJson = null;
    return fallback();
  }

  function scheduleSave(layout: DockLayout) {
    if (!restored) return;
    const serialized = serializeDockLayout(layout);
    if (serialized === lastSavedJson && pendingJson === undefined) return;
    pendingJson = serialized;
    clearTimer();
    timer = setTimeout(flush, delayMs);
  }

  function dispose() {
    flush();
  }

  return {
    restore,
    scheduleSave,
    flush,
    dispose,
  };
}
