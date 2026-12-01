import { createStore } from "zustand/vanilla";

import {
  type Appearance,
  defaultAppearance,
  migrateAppearance,
  selectedTheme,
} from "#/lib/editor/themes/appearance";
import {
  appearanceStorageKey,
  legacyAppearanceStorageKey,
  resolveTheme,
} from "#/lib/editor/themes/themes";

import { appearanceSnapshot } from "./theme-bootstrap";

type Theme = ReturnType<typeof resolveTheme>;
type Selection = Appearance["selection"];
type AppearanceStorage = Pick<Storage, "getItem" | "setItem">;

/** The account's copy of the appearance, which this browser caches. */
export type AppearanceAccount = {
  /** The account's appearance, or undefined until it has loaded. */
  get(): Appearance | undefined;
  save(appearance: Appearance): Promise<void>;
  subscribe(listener: () => void): () => void;
};

export type AppearanceState = {
  /** The saved appearance. */
  saved: Appearance;
  /** Settings' unsaved appearance, while Settings is open. */
  draft: Appearance | null;
  /** A theme shown while it is hovered or focused in Settings. */
  previewSelection: Selection | null;
  /** Whether the system prefers a dark appearance. */
  dark: boolean;
  error: string | null;
  /** What Settings shows: the draft, or the saved appearance. */
  appearance: Appearance;
  /** The theme on screen, including a preview. */
  theme: Theme;
  /** Whether the draft differs from the saved appearance. */
  dirty: boolean;
  beginDraft: () => void;
  discardDraft: () => void;
  /** Saves the draft. False when browser storage refused it. */
  commitDraft: () => boolean;
  choose: (selection: Selection) => void;
  setDraftPdfMode: (pdfMode: Appearance["pdfMode"]) => void;
  /** Saves the PDF mode right away, outside Settings. */
  setPdfMode: (pdfMode: Appearance["pdfMode"]) => void;
  preview: (selection: Selection | null) => void;
  setDark: (dark: boolean) => void;
  /** Reloads the saved appearance, after another tab changed it. */
  reload: () => void;
  /** Follows changes to the account's appearance until the returned call. */
  follow: () => () => void;
};
export type AppearanceStore = ReturnType<typeof createAppearanceStore>;

function readAppearance(storage: AppearanceStorage, userId: string) {
  try {
    const saved =
      storage.getItem(appearanceStorageKey(userId)) ??
      storage.getItem(legacyAppearanceStorageKey(userId));
    return {
      appearance: saved
        ? migrateAppearance(JSON.parse(saved))
        : defaultAppearance,
      error: null,
    };
  } catch {
    return {
      appearance: defaultAppearance,
      error:
        "Saved appearance could not be loaded. Choose a theme to save it again.",
    };
  }
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * The user's appearance in this browser, with Settings' draft and preview.
 * Derived fields keep their identity until their inputs change, so components
 * that select the theme render only when it does.
 */
export function createAppearanceStore({
  userId,
  storage,
  dark,
  account,
}: {
  userId: string;
  /** This browser's copy, which also paints the theme before the app loads. */
  storage: AppearanceStorage;
  dark: boolean;
  account?: AppearanceAccount;
}) {
  const cached = readAppearance(storage, userId);
  const fromAccount = account?.get();
  const initial = fromAccount
    ? { appearance: fromAccount, error: null }
    : cached;

  function derive(
    state: Pick<
      AppearanceState,
      "saved" | "draft" | "previewSelection" | "dark"
    >,
    previous?: AppearanceState,
  ) {
    const appearance = state.draft ?? state.saved;
    const selection = state.previewSelection ?? appearance.selection;
    const theme =
      previous &&
      previous.dark === state.dark &&
      same(
        previous.previewSelection ?? previous.appearance.selection,
        selection,
      )
        ? previous.theme
        : resolveTheme(selectedTheme(selection, state.dark));
    return {
      appearance:
        previous && same(previous.appearance, appearance)
          ? previous.appearance
          : appearance,
      theme,
      dirty: state.draft !== null && !same(state.draft, state.saved),
    };
  }

  // Saves an appearance with the colors that paint it before the app loads.
  function write(next: Appearance, dark: boolean) {
    const theme = resolveTheme(selectedTheme(next.selection, dark));
    try {
      storage.setItem(
        appearanceStorageKey(userId),
        JSON.stringify({ ...next, preview: appearanceSnapshot(theme) }),
      );
      return true;
    } catch {
      return false;
    }
  }

  return createStore<AppearanceState>()((set, get) => {
    // Every change goes through here, so derived fields stay current.
    function update(
      partial: Partial<
        Pick<
          AppearanceState,
          "saved" | "draft" | "previewSelection" | "dark" | "error"
        >
      >,
    ) {
      const previous = get();
      const next = { ...previous, ...partial };
      set({ ...partial, ...derive(next, previous) });
    }

    function persist(next: Appearance) {
      if (account)
        account.save(next).catch((cause: unknown) =>
          update({
            error: `Appearance could not be saved to your account: ${
              cause instanceof Error ? cause.message : "try Apply again."
            }`,
          }),
        );
      if (write(next, get().dark) || account) {
        update({ error: null });
        return true;
      }
      update({
        error:
          "Appearance could not be saved. Free browser storage and try Apply again.",
      });
      return false;
    }

    // Keeps the cached preview, which paints the theme before the app loads,
    // in step with this release's theme colors.
    if (!initial.error) write(initial.appearance, dark);

    // Another device or tab changed the account's appearance.
    const adopt = () => {
      if (!account) return;
      const next = account.get();
      if (!next || same(next, get().saved)) return;
      write(next, get().dark);
      const { draft, saved } = get();
      update({
        saved: next,
        // A draft nobody changed follows the account.
        draft: draft && same(draft, saved) ? next : draft,
      });
    };

    const base = {
      saved: initial.appearance,
      draft: null,
      previewSelection: null,
      dark,
      error: initial.error,
    };
    return {
      ...base,
      ...derive(base),
      beginDraft: () => update({ draft: get().saved, previewSelection: null }),
      discardDraft: () => update({ draft: null, previewSelection: null }),
      commitDraft() {
        const next = get().appearance;
        if (!persist(next)) return false;
        update({ saved: next, draft: next, previewSelection: null });
        return true;
      },
      choose: (selection) =>
        update({ draft: { ...get().appearance, selection } }),
      setDraftPdfMode: (pdfMode) =>
        update({ draft: { ...get().appearance, pdfMode } }),
      setPdfMode(pdfMode) {
        const { saved, draft } = get();
        const next = { ...saved, pdfMode };
        if (persist(next))
          update({ saved: next, draft: draft ? { ...draft, pdfMode } : null });
      },
      preview: (previewSelection) => {
        if (!same(get().previewSelection, previewSelection))
          update({ previewSelection });
      },
      setDark: (dark) => {
        if (get().dark !== dark) update({ dark });
      },
      reload() {
        const next = readAppearance(storage, userId);
        update({ saved: next.appearance, error: next.error });
      },
      follow() {
        if (!account) return () => {};
        adopt();
        return account.subscribe(adopt);
      },
    };
  });
}
