import * as v from "valibot";

import { parseSavedAppearance } from "~/features/editor/themes/appearance";
import { appearanceStorageKey } from "~/features/editor/themes/themes";

import {
  defaultSettings,
  parseSettings,
  settingsSchema,
  type Settings,
} from "./settings.schema";

export type AccountSettingsStore = {
  get(): Settings;
  isLoaded(): boolean;
  subscribe(listener: () => void): () => void;
  save(next: Settings): Promise<void>;
  refresh(): Promise<void>;
};

export function createSettingsStore(userId: string): AccountSettingsStore {
  let current: Settings = defaultSettings;
  const key = appearanceStorageKey(userId);
  try {
    const cached = localStorage.getItem(key);
    if (cached)
      current = {
        ...defaultSettings,
        appearance: parseSavedAppearance(JSON.parse(cached)),
      };
  } catch {
    // Storage can be disabled.
  }
  function remember(settings: Settings) {
    try {
      localStorage.setItem(key, JSON.stringify(settings.appearance));
    } catch {
      // Account settings still work without local storage.
    }
  }
  let loaded = false;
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
        remember(current);
      }
    } catch {
      // Keep defaults or last known value offline.
    } finally {
      loaded = true;
      notify();
    }
  }

  async function save(next: Settings) {
    const parsed = v.parse(settingsSchema, next);
    const previous = current;
    current = parsed;
    loaded = true;
    notify();
    try {
      const response = await fetch("/api/account/settings", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      if (!response.ok) throw new Error("Could not save settings");
      if (current === parsed) remember(parsed);
    } catch (error) {
      if (current === parsed) {
        current = previous;
        notify();
      }
      throw error;
    }
  }

  return {
    get: () => current,
    isLoaded: () => loaded,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    save,
    refresh,
  };
}
