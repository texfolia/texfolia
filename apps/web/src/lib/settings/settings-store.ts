import type { CompileEngine } from "@texfolia/contracts";
import { createStore } from "zustand/vanilla";

import type { FormatSettings } from "#/lib/editor/latex/format";
import type { SpellingLanguage } from "#/lib/editor/spelling/languages";
import { shortcutConflicts } from "#/lib/shortcuts/shortcuts";
import type { AppearanceStore } from "#/lib/theme/appearance-store";

import type { AccountSettingsStore } from "./settings.functions";
import type { Settings } from "./settings.schema";

export type UserSettingsSection =
  "Appearance" | "Editor" | "Spelling" | "Keyboard shortcuts" | "JSON";
export type SettingsSection = UserSettingsSection | "Project";

/** The open project's settings, which its editors share. */
export type SettingsProject = {
  id: string;
  canWrite: boolean;
  formatting: FormatSettings;
  spelling: SpellingLanguage;
  engine: CompileEngine;
  /** Saves the main document; null is the default. */
  setMainFile: (mainFile: string | null) => Promise<void>;
};

/** Saves a project setting and returns the saved value. */
export type ProjectSettingsApi = {
  formatting: (
    projectId: string,
    formatting: FormatSettings,
  ) => Promise<FormatSettings>;
  spelling: (
    projectId: string,
    language: SpellingLanguage,
  ) => Promise<SpellingLanguage>;
  engine: (projectId: string, engine: CompileEngine) => Promise<CompileEngine>;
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
  /** Project settings in effect. Each control saves optimistically. */
  formatting: FormatSettings | undefined;
  spellingLanguage: SpellingLanguage | undefined;
  engine: CompileEngine | undefined;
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
  /** Optimistically updates project formatting and rolls back on failure. */
  setFormatting: (formatting: FormatSettings) => Promise<void>;
  /** Optimistically updates project spelling language and rolls back on failure. */
  setSpellingLanguage: (language: SpellingLanguage) => Promise<void>;
  /** Optimistically updates project compile engine and rolls back on failure. */
  setEngine: (engine: CompileEngine) => Promise<void>;
  /** Optimistically updates project main file and rolls back on failure. */
  setMainFile: (mainFile: string | null) => Promise<void>;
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
  projectApi,
}: {
  preferences: PreferencesStore;
  appearance: AppearanceStore;
  project: SettingsProject | undefined;
  projectApi: ProjectSettingsApi;
}) {
  return createStore<SettingsState>()((set, get) => {
    let inFlight = false;
    let formattingSeq = 0;
    let spellingSeq = 0;
    let engineSeq = 0;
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
      formatting: initialProject?.formatting,
      spellingLanguage: initialProject?.spelling,
      engine: initialProject?.engine,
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
      async setFormatting(formatting) {
        const state = get();
        const project = state.project;
        if (!project) return;
        if (!project.canWrite) {
          set({
            error:
              "Project formatting: you have view access. Ask a project editor to save these changes.",
          });
          return;
        }
        const previous = state.formatting;
        const seq = ++formattingSeq;
        set({ formatting, error: null });
        try {
          const confirmed = await projectApi.formatting(project.id, formatting);
          if (seq === formattingSeq) set({ formatting: confirmed });
        } catch (cause) {
          if (seq === formattingSeq) {
            set({
              formatting: previous,
              error: `Project formatting: ${failure(cause)}`,
            });
          }
        }
      },
      async setSpellingLanguage(spellingLanguage) {
        const state = get();
        const project = state.project;
        if (!project) return;
        if (!project.canWrite) {
          set({
            error:
              "Project spelling: you have view access. Ask a project editor to save these changes.",
          });
          return;
        }
        const previous = state.spellingLanguage;
        const seq = ++spellingSeq;
        set({ spellingLanguage, error: null });
        try {
          const confirmed = await projectApi.spelling(
            project.id,
            spellingLanguage,
          );
          if (seq === spellingSeq) set({ spellingLanguage: confirmed });
        } catch (cause) {
          if (seq === spellingSeq) {
            set({
              spellingLanguage: previous,
              error: `Project spelling: ${failure(cause)}`,
            });
          }
        }
      },
      async setEngine(engine) {
        const state = get();
        const project = state.project;
        if (!project) return;
        if (!project.canWrite) {
          set({
            error:
              "Compiler: you have view access. Ask a project editor to save these changes.",
          });
          return;
        }
        const previous = state.engine;
        const seq = ++engineSeq;
        set({ engine, error: null });
        try {
          const confirmed = await projectApi.engine(project.id, engine);
          if (seq === engineSeq) set({ engine: confirmed });
        } catch (cause) {
          if (seq === engineSeq) {
            set({
              engine: previous,
              error: `Compiler: ${failure(cause)}`,
            });
          }
        }
      },
      async setMainFile(mainFile) {
        const project = get().project;
        if (!project) return;
        if (!project.canWrite) {
          set({
            error:
              "Main document: you have view access. Ask a project editor to save these changes.",
          });
          return;
        }
        set({ error: null });
        try {
          await project.setMainFile(mainFile);
        } catch (cause) {
          set({ error: `Main document: ${failure(cause)}` });
        }
      },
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
        if (project && project.id !== state.project?.id) {
          next.formatting = project.formatting;
          next.spellingLanguage = project.spelling;
          next.engine = project.engine;
        }
        set(next);
      },
    };
  });
}
