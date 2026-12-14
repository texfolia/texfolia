import { createEffect } from "solid-js";

import type { AccountSettingsStore } from "#/features/settings/settings.functions";

import { defaultAppearance, selectedTheme } from "./appearance";
import { applyPageTheme } from "./page-theme";
import { resolveTheme } from "./themes";

/**
 * Themes the page as the editor is themed: the account's chosen theme, or the
 * system's light or dark one, following both as they change. Without
 * settings, such as for a guest, the system's.
 */
export function usePageTheme(
  preferences: () => AccountSettingsStore | undefined,
) {
  createEffect(
    () => preferences(),
    (store) => {
      const query = window.matchMedia("(prefers-color-scheme: dark)");
      let applied: string | undefined;
      let clear: (() => void) | undefined;
      const apply = () => {
        const selection =
          store?.get().appearance.selection ?? defaultAppearance.selection;
        const theme = resolveTheme(selectedTheme(selection, query.matches));
        if (theme.id === applied) return;
        applied = theme.id;
        clear?.();
        clear = applyPageTheme(theme);
      };
      apply();
      const unsubscribe = store?.subscribe(apply);
      query.addEventListener("change", apply);
      return () => {
        unsubscribe?.();
        query.removeEventListener("change", apply);
        clear?.();
      };
    },
  );
}
