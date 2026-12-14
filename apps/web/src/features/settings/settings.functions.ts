import type { Appearance } from "#/features/editor/themes/appearance";

import {
  defaultSettings,
  parseSettings,
  type Settings,
} from "./settings.schema";

export type AccountSettingsStore = {
  /** The settings in effect, with any theme being previewed. */
  get(): Settings;
  saved(): Settings;
  previewTheme(selection: Appearance["selection"] | null): void;
  isLoaded(): boolean;
  subscribe(listener: () => void): () => void;
  save(next: Settings): Promise<void>;
  refresh(): Promise<void>;
};

export function createSettingsStore(): AccountSettingsStore {
  let current: Settings = defaultSettings;
  let loaded = false;
  let preview: Appearance["selection"] | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) listener();
  };

  async function refresh() {
    if (typeof fetch !== "function") return;
    try {
      const response = await fetch("/api/account/settings", {
        credentials: "same-origin",
      });
      if (response.ok) {
        current = parseSettings(await response.json());
      }
    } catch {
      // Keep defaults or last known value offline.
    } finally {
      loaded = true;
      notify();
    }
  }

  async function save(next: Settings) {
    const parsed = parseSettings(next);
    current = parsed;
    loaded = true;
    notify();
    const response = await fetch("/api/account/settings", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed),
    });
    if (!response.ok) throw new Error("Could not save settings");
  }

  return {
    get: () =>
      preview
        ? {
            ...current,
            appearance: { ...current.appearance, selection: preview },
          }
        : current,
    saved: () => current,
    previewTheme(selection) {
      if (selection === preview) return;
      preview = selection;
      notify();
    },
    isLoaded: () => loaded,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    save,
    refresh,
  };
}
