import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { appearanceStorageKey } from "#/lib/editor/themes/themes";
import {
  type AppearanceState,
  type AppearanceStore,
  createAppearanceStore,
} from "#/lib/theme/appearance-store";

const ThemeContext = createContext<AppearanceStore | null>(null);

type ThemeProviderProps = {
  userId: string;
  children: ReactNode;
};

export function ThemeProvider(props: ThemeProviderProps) {
  return <AccountTheme key={props.userId} {...props} />;
}

function AccountTheme({ userId, children }: ThemeProviderProps) {
  const [store] = useState(() =>
    createAppearanceStore({
      userId,
      storage: localStorage,
      dark: matchMedia("(prefers-color-scheme: dark)").matches,
    }),
  );
  const theme = useStore(store, (state) => state.theme);

  useLayoutEffect(() => {
    // Authenticated pages are client rendered. Apply before their first paint,
    // including body portals, and restore the brand before leaving the app.
    const root = document.documentElement;
    root.classList.toggle("dark", theme.mode === "dark");
    root.style.colorScheme = theme.mode;
    root.dataset.appTheme = theme.name;
    for (const [key, value] of Object.entries(theme.variables))
      root.style.setProperty(key, value);
    return () => {
      for (const key of Object.keys(theme.variables))
        root.style.removeProperty(key);
      root.classList.remove("dark");
      root.style.removeProperty("color-scheme");
      delete root.dataset.appTheme;
    };
  }, [theme]);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const changed = () => store.getState().setDark(media.matches);
    changed();
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, [store]);

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === appearanceStorageKey(userId) || event.key === null)
        store.getState().reload();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [store, userId]);

  return <ThemeContext value={store}>{children}</ThemeContext>;
}

export function useThemeStore() {
  const store = useContext(ThemeContext);
  if (!store) throw new Error("Missing app theme provider");
  return store;
}

/**
 * A slice of the appearance state. Objects and arrays are compared shallowly,
 * so a component renders only when a field it selected changes.
 */
export function useTheme<T>(selector: (state: AppearanceState) => T): T {
  return useStore(useThemeStore(), useShallow(selector));
}
