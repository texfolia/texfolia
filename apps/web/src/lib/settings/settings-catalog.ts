import type { ComponentType } from "react";

import type {
  ProjectSettingsSection,
  SettingsSection,
  UserSettingsSection,
} from "#/lib/settings/settings-store";

export type SettingsScope = "user" | "project";

/** One row of Settings, which search finds by its words. */
export type SettingEntry = {
  id: string;
  section: SettingsSection;
  title: string;
  description?: string;
  /** The key as its file writes it, such as `[compile] engine`. */
  settingKey?: string;
  /** More words search finds it by. */
  keywords?: string;
  Row: ComponentType;
};

export const userSections = [
  "Appearance",
  "Editor",
  "Spelling",
  "Keyboard shortcuts",
  "JSON",
] as const satisfies readonly UserSettingsSection[];

export const projectSections = [
  "Compile",
  "Formatting",
  "Spelling and grammar",
  "Linting",
] as const satisfies readonly ProjectSettingsSection[];

export const scopeOf = (section: SettingsSection): SettingsScope =>
  (projectSections as readonly string[]).includes(section) ? "project" : "user";

/**
 * Whether an entry matches a search: every word of the query appears in its
 * section, title, description, key or keywords, ignoring case.
 */
export function matchesQuery(entry: SettingEntry, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [
    entry.section,
    entry.title,
    entry.description,
    entry.settingKey,
    entry.keywords,
  ]
    .join(" ")
    .toLowerCase();
  return words.every((word) => text.includes(word));
}
