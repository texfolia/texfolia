import { useNavigate } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";

import {
  updateProjectEngine,
  updateProjectFormatting,
  updateProjectSpelling,
} from "#/lib/projects/project.functions";
import {
  createSettingsStore,
  type ProjectSettingsApi,
  settingsDirty,
  type SettingsProject,
  type SettingsState,
  type SettingsStore,
} from "#/lib/settings/settings-store";
import { createBrowserSettingsStore } from "#/lib/settings/settings.functions";
import {
  ShortcutsProvider,
  useAppShortcut,
} from "#/providers/shortcuts-provider";
import { useTheme, useThemeStore } from "#/providers/theme-provider";

export type {
  SettingsSection,
  UserSettingsSection,
} from "#/lib/settings/settings-store";

const projectApi: ProjectSettingsApi = {
  formatting: (projectId, formatting) =>
    updateProjectFormatting({ data: { projectId, formatting } }),
  spelling: (projectId, language) =>
    updateProjectSpelling({ data: { projectId, language } }),
  engine: (projectId, engine) =>
    updateProjectEngine({ data: { projectId, engine } }),
};

const SettingsContext = createContext<SettingsStore | null>(null);

/** Injects the settings store. Components read it with `useSettings`. */
export function SettingsProvider({
  userId,
  project,
  children,
}: {
  userId: string;
  project?: SettingsProject;
  children: ReactNode;
}) {
  const appearance = useThemeStore();
  const [preferences] = useState(() =>
    createBrowserSettingsStore(window, userId),
  );
  const [store] = useState(() =>
    createSettingsStore({ preferences, appearance, project, projectApi }),
  );
  useEffect(
    () => preferences.subscribe(() => store.getState().sync(project)),
    [preferences, store, project],
  );
  useEffect(() => store.getState().sync(project), [store, project]);
  const { shortcuts, keymap } = useStore(
    store,
    useShallow(({ preferences }) => ({
      shortcuts: preferences.shortcuts,
      keymap: preferences.editor.keymap,
    })),
  );
  return (
    <SettingsContext value={store}>
      <ShortcutsProvider overrides={shortcuts} editorKeymap={keymap}>
        <SettingsShortcuts />
        {children}
      </ShortcutsProvider>
    </SettingsContext>
  );
}

function SettingsShortcuts() {
  const { hasProject, setOpen, setSection } = useSettings(
    ({ project, setOpen, setSection }) => ({
      hasProject: !!project,
      setOpen,
      setSection,
    }),
  );
  const navigate = useNavigate();
  const open = (shortcuts: boolean) => {
    setSection(shortcuts ? "Keyboard shortcuts" : "Appearance");
    if (hasProject) setOpen(true);
    else
      void navigate({
        to: "/settings/preferences",
        search: { section: shortcuts ? "shortcuts" : undefined },
      });
  };
  useAppShortcut("settings", () => open(false));
  useAppShortcut("shortcuts", () => open(true));
  return null;
}

export function useSettingsStore() {
  const store = useContext(SettingsContext);
  if (!store) throw new Error("Missing settings provider");
  return store;
}

/**
 * A slice of the settings, including the dialog's draft. Objects and arrays
 * are compared shallowly, so a component renders only when a field it
 * selected changes.
 */
export function useSettings<T>(selector: (state: SettingsState) => T): T {
  return useStore(useSettingsStore(), useShallow(selector));
}

/** Whether Settings has unsaved changes, including to the appearance. */
export function useSettingsDirty() {
  const settings = useSettings(settingsDirty);
  const appearance = useTheme((state) => state.dirty);
  return settings || appearance;
}
