import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onSettled,
  useContext,
  type ParentProps,
} from "solid-js";

import { loadAccountId } from "~/data/auth/flows";
import {
  defaultAppearance,
  selectedTheme,
  type Appearance,
} from "~/features/editor/themes/appearance";
import {
  applyPageTheme,
  pageThemeProperties,
} from "~/features/editor/themes/page-theme";
import {
  catalogTheme,
  resolveTheme,
  type ThemeDefinition,
} from "~/features/editor/themes/themes";
import { holdAccountSettings } from "~/features/settings/account-settings.browser";
import type { AccountSettingsStore } from "~/features/settings/settings.functions";

function initialColors(id: "githubLight" | "githubDark") {
  const properties = pageThemeProperties(resolveTheme(catalogTheme(id)));
  return Object.entries(properties)
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}

const systemColors = `:root{${initialColors("githubLight")}}@media(prefers-color-scheme: dark){:root{${initialColors("githubDark")}}}`;

type ThemeContextValue = {
  dark: () => boolean;
  theme: () => ReturnType<typeof resolveTheme>;
  appearance: () => Appearance;
  store: () => AccountSettingsStore | undefined;
  preview: (theme: ThemeDefinition | undefined) => void;
};

const ThemeContext = createContext<ThemeContextValue>();

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemeProvider is missing.");
  return context;
}

export function ThemeProvider(props: ParentProps) {
  const [dark, setDark] = createSignal(false);
  const [appearance, setAppearance] = createSignal(defaultAppearance);
  const [store, setStore] = createSignal<AccountSettingsStore>();
  const [preview, setPreview] = createSignal<ThemeDefinition>();
  const theme = createMemo(() => {
    const { selection, customThemes } = appearance();
    return resolveTheme(
      preview() ?? selectedTheme(selection, dark(), customThemes),
    );
  });

  onSettled(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setDark(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });

  createEffect(
    () => loadAccountId(),
    (id) => {
      const account = id ? holdAccountSettings(id) : undefined;
      const settings = account?.account.store;
      const sync = () => {
        setAppearance(settings?.get().appearance ?? defaultAppearance);
        setStore(settings?.isLoaded() ? settings : undefined);
      };
      sync();
      const unsubscribe = settings?.subscribe(sync);
      return () => {
        unsubscribe?.();
        account?.release();
      };
    },
  );
  createEffect(theme, (value) => applyPageTheme(value));

  return (
    <ThemeContext
      value={{ dark, theme, appearance, store, preview: setPreview }}
    >
      <style>{systemColors}</style>
      {props.children}
    </ThemeContext>
  );
}
