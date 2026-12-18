import { parseSavedAppearance } from "~/lib/editor/themes/appearance";
import { appearanceStorageKey } from "~/lib/editor/themes/themes";
import {
  defaultSettings,
  parseSettings,
  type Settings,
} from "~/lib/settings/settings.schema";

export function cachedSettings(userId: string): Settings {
  const key = appearanceStorageKey(userId);
  try {
    const cached = localStorage.getItem(key);
    if (cached)
      return {
        ...defaultSettings,
        appearance: parseSavedAppearance(JSON.parse(cached)),
      };
  } catch {
    // Storage can be disabled.
  }
  return defaultSettings;
}

export function rememberAppearance(userId: string, settings: Settings) {
  try {
    localStorage.setItem(
      appearanceStorageKey(userId),
      JSON.stringify(settings.appearance),
    );
  } catch {
    // Account settings still work without local storage.
  }
}

export async function fetchSettings() {
  const response = await fetch("/api/account/settings", {
    credentials: "same-origin",
  });
  if (response.ok) {
    return parseSettings(await response.json());
  }
  return null;
}

export async function putSettings(parsed: Settings) {
  const response = await fetch("/api/account/settings", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed),
  });
  if (!response.ok) throw new Error("Could not save settings");
}
