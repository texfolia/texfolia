import type { Config, ConfigValue, FileDiagnostic } from "@texfolia/latex";
import { createStore } from "zustand/vanilla";

import type { ProjectSettings } from "#/lib/projects/project-config";
import { shortcutConflicts } from "#/lib/shortcuts/shortcuts";
import type { AppearanceStore } from "#/lib/theme/appearance-store";

import type { AccountSettingsStore } from "./settings.functions";
import type { Settings } from "./settings.schema";

export type UserSettingsSection =
  | "Appearance"
  | "Editor"
  | "Spelling"
  | "Keyboard shortcuts"
  | "JSON";
export type ProjectSettingsSection =
  | "Compile"
  | "Formatting"
  | "Spelling and grammar"
  | "Linting";
export type SettingsSection = UserSettingsSection | ProjectSettingsSection;

/** The open project, whose settings its editors share. */
export type SettingsProject = { id: string; canWrite: boolean };

/**
 * The open project's texfolia.toml, which holds its settings. The workspace
 * reads it from the file's live text as people edit it.
 */
export type ProjectConfigState = {
  /** The file's text, or undefined when the project has none. */
  text: string | undefined;
  /** The file's settings, or undefined when it isn't valid. */
  config: Config | undefined;
  /** Mistakes in the file. */
  problems: FileDiagnostic[];
  /** The settings in effect. */
  settings: ProjectSettings;
  /**
   * Sets one key, such as `["compile", "engine"]`, or removes it with
   * undefined. Creates the file when the project has none.
   */
  edit: (
    path: readonly string[],
    value: ConfigValue | undefined,
  ) => Promise<void>;
  /**
   * Why setting a key to a value would make the file invalid, as the parser
   * the texfolia command uses says, or undefined when it wouldn't. Settings
   * shows it instead of writing the value.
   */
  check: (
    path: readonly string[],
    value: ConfigValue | undefined,
  ) => string | undefined;
  /** Opens the file in an editor tab, creating it when it's missing. */
  open: () => Promise<void>;
};

type PreferencesStore = AccountSettingsStore;

export type SettingsState = {
  /** The user's preferences in effect. They change only when applied. */
  preferences: Settings;
  /** Entries of settings.json and keybindings.json that were ignored. */
  problems: ReturnType<PreferencesStore["getProblems"]>;
  /** The settings dialog's unsaved preferences, while it is open. */
  draft: Settings | null;
  project: SettingsProject | undefined;
  /** The open project's texfolia.toml, once the workspace has read it. */
  projectConfig: ProjectConfigState | undefined;
  error: string | null;
  open: boolean;
  closeGuard: boolean;
  section: SettingsSection;
  saving: boolean;

  setOpen: (open: boolean) => void;
  begin: () => void;
  discard: () => void;
  /** Saves every changed user preference. Resolves false when any failed. */
  apply: (close?: boolean) => Promise<boolean>;
  /** Replaces one part of the draft preferences. */
  setDraft: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  /**
   * Sets one key of the project's texfolia.toml, or removes it with
   * undefined, and reports a failure in Settings.
   */
  setProjectConfig: (
    path: readonly string[],
    value: ConfigValue | undefined,
  ) => Promise<void>;
  /** Takes the project's texfolia.toml as the workspace reads it. */
  syncProjectConfig: (config: ProjectConfigState | undefined) => void;
  setCloseGuard: (closeGuard: boolean) => void;
  setSection: (section: SettingsSection) => void;
  /** Adds a word to the personal dictionary right away. */
  addWord: (word: string) => void;
  /** Saves editor preferences right away, outside the dialog. */
  updateEditor: (editor: Settings["editor"]) => void;
  /** Takes the saved preferences and project settings again. */
  sync: (project: SettingsProject | undefined) => void;
};
export type SettingsStore = ReturnType<typeof createSettingsStore>;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The preferences Settings shows: the draft, or those in effect. */
export const draftOf = (state: SettingsState) =>
  state.draft ?? state.preferences;

/** The message Settings shows, if any. */
export const settingsError = (state: SettingsState) => state.error;

/** Whether Settings has unsaved user preference changes. */
export function settingsDirty(state: SettingsState) {
  return (
    state.draft !== null &&
    // Appearance has its own draft in the appearance store.
    !same(
      { ...state.draft, appearance: state.preferences.appearance },
      state.preferences,
    )
  );
}

const failure = (cause: unknown) =>
  cause instanceof Error ? cause.message : "could not be saved. Try again.";

/**
 * Settings and their dialog's draft. Appearance has its own store, whose draft
 * the dialog begins, applies and discards along with this one. Project settings
 * write optimistically right away and roll back on failure.
 */
export function createSettingsStore({
  preferences: saved,
  appearance,
  project: initialProject,
}: {
  preferences: PreferencesStore;
  appearance: AppearanceStore;
  project: SettingsProject | undefined;
}) {
  return createStore<SettingsState>()((set, get) => {
    let inFlight = false;
    const dirty = () => settingsDirty(get()) || appearance.getState().dirty;

    function discard() {
      if (inFlight) return;
      appearance.getState().discardDraft();
      set({
        draft: null,
        closeGuard: false,
        open: false,
      });
    }

    return {
      preferences: saved.get(),
      problems: saved.getProblems(),
      draft: null,
      project: initialProject,
      projectConfig: undefined,
      error: null,
      open: false,
      closeGuard: false,
      section: "Appearance",
      saving: false,

      begin() {
        const state = get();
        if (state.open) return;
        appearance.getState().beginDraft();
        set({
          draft: state.preferences,
          error: null,
          open: true,
        });
      },
      discard,
      setOpen(open) {
        if (inFlight) return;
        if (open) get().begin();
        else if (dirty()) set({ closeGuard: true });
        else discard();
      },
      async apply(close = false) {
        if (inFlight) return false;
        const state = get();
        if (state.draft && shortcutConflicts(state.draft.shortcuts).length) {
          set({
            error: "Resolve shortcut conflicts before applying settings.",
          });
          return false;
        }
        inFlight = true;
        set({ saving: true, error: null });
        const failures: string[] = [];
        try {
          const { draft } = state;
          if (draft && !same(draft, state.preferences)) {
            try {
              // Appearance has its own draft, committed below.
              await saved.save({
                ...draft,
                appearance: saved.get().appearance,
              });
              set({ preferences: saved.get() });
            } catch (cause) {
              failures.push(`User preferences: ${failure(cause)}`);
            }
          }
          const theme = appearance.getState();
          if (theme.dirty && !theme.commitDraft())
            failures.push(
              "Appearance could not be saved. Free browser storage and try Apply again.",
            );
          if (failures.length) {
            set({ error: failures.join(" ") });
            return false;
          }
          set({ closeGuard: false });
          if (close) {
            appearance.getState().discardDraft();
            set({ draft: null, open: false });
          }
          return true;
        } finally {
          inFlight = false;
          set({ saving: false });
        }
      },
      setDraft(key, value) {
        set({ draft: { ...draftOf(get()), [key]: value } });
      },
      async setProjectConfig(path, value) {
        const { project, projectConfig } = get();
        if (!project || !projectConfig) return;
        if (!project.canWrite) {
          set({
            error:
              "Project settings: you have view access. Ask a project editor to change them.",
          });
          return;
        }
        set({ error: null });
        try {
          await projectConfig.edit(path, value);
        } catch (cause) {
          set({ error: `Project settings: ${failure(cause)}` });
        }
      },
      syncProjectConfig: (projectConfig) => set({ projectConfig }),
      setCloseGuard: (closeGuard) => set({ closeGuard }),
      setSection: (section) => set({ section }),
      addWord(word) {
        set({ error: null });
        saved.addWord(word).catch((cause: unknown) =>
          set({
            error: `The word could not be added to your dictionary: ${failure(cause)}`,
          }),
        );
      },
      updateEditor(editor) {
        set({ error: null });
        saved.updateEditor(editor).catch((cause: unknown) =>
          set({
            error: `Your preference could not be saved: ${failure(cause)}`,
          }),
        );
      },
      sync(project) {
        const state = get();
        const preferences = saved.get();
        const next: Partial<SettingsState> = {
          project,
          problems: saved.getProblems(),
        };
        if (preferences !== state.preferences) {
          next.preferences = preferences;
          // A draft nobody changed follows the saved preferences.
          if (state.draft)
            next.draft = same(
              { ...state.draft, appearance: state.preferences.appearance },
              state.preferences,
            )
              ? preferences
              : { ...state.draft, appearance: preferences.appearance };
        }
        set(next);
      },
    };
  });
}
