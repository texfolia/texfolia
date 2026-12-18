import * as v from "valibot";

import {
  cachedSettings,
  rememberAppearance,
  fetchSettings,
  putSettings,
} from "~/data/settings/preferences";

import { settingsSchema, type Settings } from "./settings.schema";

export type AccountSettingsStore = {
  get(): Settings;
  isLoaded(): boolean;
  subscribe(listener: () => void): () => void;
  save(next: Settings): Promise<void>;
  refresh(): Promise<void>;
};

export function createSettingsStore(userId: string): AccountSettingsStore {
  let current = cachedSettings(userId);
  let loaded = false;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) listener();
  };

  async function refresh() {
    if (typeof fetch !== "function") return;
    try {
      const settings = await fetchSettings();
      if (settings) {
        current = settings;
        rememberAppearance(userId, current);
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
      await putSettings(parsed);
      if (current === parsed) rememberAppearance(userId, parsed);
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
