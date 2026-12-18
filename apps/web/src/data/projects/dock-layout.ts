import type { DockLayout } from "~/components/ui/dock-primitive";
import {
  type RestoreDockLayoutContext,
  serializeDockLayout,
  restoreDockLayout,
} from "~/lib/projects/dock-layout";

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
