import type { CompileEngine } from "@texfolia/contracts";
import { createStore } from "zustand/vanilla";

import type { FormatSettings } from "#/lib/editor/latex/format";
import type { SpellingLanguage } from "#/lib/editor/spelling/languages";
import { shortcutConflicts } from "#/lib/shortcuts/shortcuts";
import type { AppearanceStore } from "#/lib/theme/appearance-store";

import type { createBrowserSettingsStore } from "./settings.functions";
import type { Settings } from "./settings.schema";

export type UserSettingsSection =
  "Appearance" | "Editor" | "Spelling" | "Keyboard shortcuts";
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

type PreferencesStore = ReturnType<typeof createBrowserSettingsStore>;

export type SettingsState = {
  /** The user's preferences in effect. They change only when applied. */
  preferences: Settings;
  /** Why the saved preferences could not be loaded, if they could not. */
  loadError: string | null;
  /** Why preferences last only until the page is left, if they do. */
  warning: string | null;
  /** The settings dialog's unsaved preferences, while it is open. */
  draft: Settings | null;
  project: SettingsProject | undefined;
  /** Project settings in effect. */
  formatting: FormatSettings | undefined;
  spellingLanguage: SpellingLanguage | undefined;
  engine: CompileEngine | undefined;
  draftFormatting: FormatSettings | undefined;
  draftSpelling: SpellingLanguage | undefined;
  draftEngine: CompileEngine | undefined;
  /**
   * Undefined until it is changed. The file tree also sets the main document,
   * so the file store holds the saved one.
   */
  draftMainFile: string | null | undefined;
  error: string | null;
  open: boolean;
  closeGuard: boolean;
  section: SettingsSection;
  saving: boolean;

  setOpen: (open: boolean) => void;
  begin: () => void;
  discard: () => void;
  /** Saves every changed setting. Resolves false when any failed. */
  apply: (close?: boolean) => Promise<boolean>;
  /** Replaces one part of the draft preferences. */
  setDraft: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  setDraftFormatting: (formatting: FormatSettings) => void;
  setDraftSpelling: (language: SpellingLanguage) => void;
  setDraftEngine: (engine: CompileEngine) => void;
  setDraftMainFile: (mainFile: string | null | undefined) => void;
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
export const settingsError = (state: SettingsState) =>
  state.error ?? state.loadError ?? state.warning;

/** Whether Settings has unsaved user or project changes. */
export function settingsDirty(state: SettingsState) {
  return (
    (state.draft !== null && !same(state.draft, state.preferences)) ||
    !same(state.draftFormatting, state.formatting) ||
    state.draftSpelling !== state.spellingLanguage ||
    state.draftEngine !== state.engine ||
    state.draftMainFile !== undefined
  );
}

const failure = (cause: unknown) =>
  cause instanceof Error
    ? cause.message
    : "could not be saved. Try Apply again.";

/**
 * Settings and their dialog's draft. Appearance has its own store, whose draft
 * the dialog begins, applies and discards along with this one.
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
    const dirty = () => settingsDirty(get()) || appearance.getState().dirty;

    function discard() {
      if (inFlight) return;
      const state = get();
      appearance.getState().discardDraft();
      set({
        draft: null,
        draftFormatting: state.formatting,
        draftSpelling: state.spellingLanguage,
        draftEngine: state.engine,
        draftMainFile: undefined,
        closeGuard: false,
        open: false,
      });
    }

    function userReadyError() {
      return saved.getLoadError()
        ? "Browser preferences could not be loaded. Reload to try again."
        : null;
    }

    async function saveProjectSetting<T>(
      label: string,
      run: (project: SettingsProject) => Promise<T>,
      failures: string[],
    ): Promise<T | undefined> {
      const { project } = get();
      if (!project) return undefined;
      if (!project.canWrite) {
        failures.push(
          `${label}: you have view access. Ask a project editor to save these changes.`,
        );
        return undefined;
      }
      try {
        return await run(project);
      } catch (cause) {
        failures.push(`${label}: ${failure(cause)}`);
        return undefined;
      }
    }

    const writable = () => !!get().project?.canWrite;

    return {
      preferences: saved.get(),
      loadError: saved.getLoadError(),
      warning: saved.warning,
      draft: null,
      project: initialProject,
      formatting: initialProject?.formatting,
      spellingLanguage: initialProject?.spelling,
      engine: initialProject?.engine,
      draftFormatting: initialProject?.formatting,
      draftSpelling: initialProject?.spelling,
      draftEngine: initialProject?.engine,
      draftMainFile: undefined,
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
          draftFormatting: state.formatting,
          draftSpelling: state.spellingLanguage,
          draftEngine: state.engine,
          draftMainFile: undefined,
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
          const {
            draft,
            draftFormatting,
            draftSpelling,
            draftEngine,
            draftMainFile,
          } = state;
          if (draftFormatting && !same(draftFormatting, state.formatting)) {
            const formatting = await saveProjectSetting(
              "Project formatting",
              (project) => projectApi.formatting(project.id, draftFormatting),
              failures,
            );
            if (formatting) set({ formatting });
          }
          if (draftSpelling && draftSpelling !== state.spellingLanguage) {
            const spellingLanguage = await saveProjectSetting(
              "Project spelling",
              (project) => projectApi.spelling(project.id, draftSpelling),
              failures,
            );
            if (spellingLanguage) set({ spellingLanguage });
          }
          if (draftEngine && draftEngine !== state.engine) {
            const engine = await saveProjectSetting(
              "Compiler",
              (project) => projectApi.engine(project.id, draftEngine),
              failures,
            );
            if (engine) set({ engine });
          }
          if (draftMainFile !== undefined) {
            const done = await saveProjectSetting(
              "Main document",
              async (project) => {
                await project.setMainFile(draftMainFile);
                return true;
              },
              failures,
            );
            if (done) set({ draftMainFile: undefined });
          }
          if (draft && !same(draft, state.preferences)) {
            try {
              const notReady = userReadyError();
              if (notReady) throw new Error(notReady);
              saved.save(draft);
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
      setDraftFormatting(draftFormatting) {
        if (writable()) set({ draftFormatting });
      },
      setDraftSpelling(draftSpelling) {
        if (writable()) set({ draftSpelling });
      },
      setDraftEngine(draftEngine) {
        if (writable()) set({ draftEngine });
      },
      setDraftMainFile(draftMainFile) {
        if (writable()) set({ draftMainFile });
      },
      setCloseGuard: (closeGuard) => set({ closeGuard }),
      setSection: (section) => set({ section }),
      addWord(word) {
        const notReady = userReadyError();
        if (notReady) return set({ error: notReady });
        set({ error: null });
        try {
          saved.addWord(word);
        } catch {
          set({
            error:
              "The word could not be added to your dictionary. Check browser storage and try again.",
          });
        }
      },
      updateEditor(editor) {
        const notReady = userReadyError();
        if (notReady) return set({ error: notReady });
        set({ error: null });
        try {
          saved.updateEditor(editor);
        } catch {
          set({
            error:
              "Your preference could not be saved. Check browser storage and try again.",
          });
        }
      },
      sync(project) {
        const state = get();
        const preferences = saved.get();
        const next: Partial<SettingsState> = {
          project,
          loadError: saved.getLoadError(),
        };
        if (preferences !== state.preferences) {
          next.preferences = preferences;
          // A draft nobody changed follows the saved preferences.
          if (state.draft && same(state.draft, state.preferences))
            next.draft = preferences;
        }
        if (project && !same(project.formatting, state.formatting)) {
          next.formatting = project.formatting;
          if (
            !state.draftFormatting ||
            same(state.draftFormatting, state.formatting)
          )
            next.draftFormatting = project.formatting;
        }
        if (project && project.spelling !== state.spellingLanguage) {
          next.spellingLanguage = project.spelling;
          if (
            !state.draftSpelling ||
            state.draftSpelling === state.spellingLanguage
          )
            next.draftSpelling = project.spelling;
        }
        set(next);
      },
    };
  });
}
