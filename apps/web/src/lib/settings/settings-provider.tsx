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

import type { AccountSettings } from "#/lib/settings/account-settings.browser";
import {
  createSettingsStore,
  settingsDirty,
  type SettingsProject,
  type SettingsState,
  type SettingsStore,
} from "#/lib/settings/settings-store";
import { useAccountSettings } from "#/lib/settings/use-account-settings";
import {
  ShortcutsProvider,
  useAppShortcut,
} from "#/lib/shortcuts/shortcuts-provider";
import { useTheme, useThemeStore } from "#/lib/theme/theme-provider";

export type {
  ProjectConfigState,
  ProjectSettingsSection,
  SettingsSection,
  UserSettingsSection,
} from "#/lib/settings/settings-store";

const SettingsContext = createContext<SettingsStore | null>(null);
const AccountContext = createContext<AccountSettings | null>(null);

/**
 * settings.json and keybindings.json as Yjs documents, for the JSON view:
 * null while they load, or an error when they could not.
 */
export function useAccountDocuments() {
  const account = useContext(AccountContext);
  if (!account) throw new Error("Missing settings provider");
  const [documents, setDocuments] = useState<
    Awaited<ReturnType<AccountSettings["documents"]>> | Error | null
  >(null);
  useEffect(() => {
    let current = true;
    void account.documents().then(
      (files) => current && setDocuments(files),
      (error: unknown) =>
        current &&
        setDocuments(
          error instanceof Error
            ? error
            : new Error("Your settings could not be loaded."),
        ),
    );
    return () => {
      current = false;
    };
  }, [account]);
  return documents;
}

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
  const account = useAccountSettings(userId);
  const preferences = account.store;
  const [store] = useState(() =>
    createSettingsStore({ preferences, appearance, project }),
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
      <AccountContext value={account}>
        <ShortcutsProvider overrides={shortcuts} editorKeymap={keymap}>
          <SettingsShortcuts />
          {children}
        </ShortcutsProvider>
      </AccountContext>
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

function useSettingsStore() {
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
