import { removeDockPanel } from "../components/ui/dock/operations.ts";
import {
  encodeDockLayout,
  isRecord,
  restoreDockLayout,
  type RestoreDockLayoutContext,
} from "./dock-layout.ts";
import {
  defaultBottom,
  defaultSidebars,
  isSidebarTool,
  maxSidebarSize,
  minSidebarSize,
  reconcileSidebars,
  type Sidebar,
  sidebarFor,
  type SidebarTool,
  type WorkspaceLayout,
} from "./sidebar-layout.ts";

function serialize({ layout, sidebars, bottom }: WorkspaceLayout) {
  return JSON.stringify({
    version: 2,
    dock: encodeDockLayout(layout),
    bottom,
    sidebars,
  });
}

function readSidebar(
  value: unknown,
  fallback: Sidebar,
  seen: Set<SidebarTool>,
  context: RestoreDockLayoutContext,
): Sidebar {
  const { panels, active, collapsed, size } = isRecord(value)
    ? value
    : fallback;
  const tools: SidebarTool[] = [];
  for (const id of Array.isArray(panels) ? panels : fallback.panels) {
    if (
      !isSidebarTool(id) ||
      seen.has(id) ||
      context.isToolPanelAllowed?.(id) === false
    )
      continue;
    seen.add(id);
    tools.push(id);
  }
  return {
    panels: tools,
    active:
      isSidebarTool(active) && tools.includes(active)
        ? active
        : (tools[0] ?? null),
    collapsed:
      !tools.length ||
      (typeof collapsed === "boolean" ? collapsed : fallback.collapsed),
    size:
      typeof size === "number" && Number.isFinite(size)
        ? Math.max(minSidebarSize, Math.min(maxSidebarSize, size))
        : fallback.size,
  };
}

export function restoreWorkspaceLayout(
  raw: string | null,
  context: RestoreDockLayoutContext,
): WorkspaceLayout | null {
  if (!raw) return null;
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(saved) || (saved.version !== 1 && saved.version !== 2))
    return null;
  const legacy = saved.version === 1;
  const restored = restoreDockLayout(legacy ? saved : saved.dock, context);
  if (!restored || (legacy && !restored.root)) return null;
  const layout = legacy ? removeDockPanel(restored, "project") : restored;
  const defaults = defaultSidebars();
  const sides = isRecord(saved.sidebars) ? saved.sidebars : {};
  const seen = new Set<SidebarTool>();
  const left = readSidebar(sides.left, defaults.left, seen, context);
  const right = readSidebar(sides.right, defaults.right, seen, context);
  const sidebars = reconcileSidebars({ left, right }, layout);
  const bottom = isRecord(saved.bottom) ? saved.bottom : {};
  const moved =
    layout.panels.problems ||
    sidebarFor(sidebars, "problems") ||
    bottom.display === "moved";
  return {
    layout,
    sidebars,
    bottom: {
      display: moved ? "moved" : bottom.display === "open" ? "open" : "closed",
      tab: bottom.tab === "output" ? "output" : "problems",
      size:
        typeof bottom.size === "number" &&
        bottom.size >= 12 &&
        bottom.size <= 80
          ? bottom.size
          : defaultBottom.size,
    },
  };
}

export function projectDockLayoutPrefix(userId: string) {
  return `texfolia:dock:${userId}:`;
}

export function projectDockLayoutKey(userId: string, projectId: string) {
  return `${projectDockLayoutPrefix(userId)}${projectId}`;
}

export type DockLayoutStorage = Pick<Storage, "getItem" | "setItem">;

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
    fallback: () => WorkspaceLayout,
  ) => WorkspaceLayout;
  scheduleSave: (layout: WorkspaceLayout) => void;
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
  let pending: WorkspaceLayout | undefined;
  let lastSavedJson: string | null | undefined;

  function clearTimer() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function flush() {
    clearTimer();
    if (!pending) return;
    const next = serialize(pending);
    pending = undefined;
    if (next === lastSavedJson) return;
    const storage = resolveStorage();
    if (!storage) return;
    try {
      storage.setItem(key, next);
      lastSavedJson = next;
    } catch {
      // Ignore unavailable storage or quota errors; layout stays in memory.
    }
  }

  function restore(
    context: RestoreDockLayoutContext,
    fallback: () => WorkspaceLayout,
  ): WorkspaceLayout {
    clearTimer();
    pending = undefined;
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
    const layout = restoreWorkspaceLayout(raw, context);
    if (layout) {
      lastSavedJson = serialize(layout);
      return layout;
    }
    lastSavedJson = null;
    return fallback();
  }

  function scheduleSave(layout: WorkspaceLayout) {
    if (!restored) return;
    pending = layout;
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
