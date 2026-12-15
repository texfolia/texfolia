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
  activeMode,
  defaultAppearance,
  slotSource,
  type Appearance,
} from "~/features/editor/themes/appearance";
import {
  applyPageTheme,
  pageThemeProperties,
} from "~/features/editor/themes/page-theme";
import type { Mode } from "~/features/editor/themes/roles";
import {
  resolveVariant,
  type ResolvedTheme,
} from "~/features/editor/themes/themes";
import { holdAccountSettings } from "~/features/settings/account-settings.browser";
import type { AccountSettingsStore } from "~/features/settings/settings.functions";

function initialColors(mode: Mode) {
  const properties = pageThemeProperties(
    resolveVariant(slotSource(defaultAppearance, mode)),
  );
  return Object.entries(properties)
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}

const systemColors = `:root{${initialColors("light")}}@media(prefers-color-scheme: dark){:root{${initialColors("dark")}}}`;

type ThemeContextValue = {
  /** Whether the system prefers dark. */
  dark: () => boolean;
  theme: () => ResolvedTheme;
  /** The saved appearance. */
  appearance: () => Appearance;
  store: () => AccountSettingsStore | undefined;
  /** Shows another appearance on the page until it's cleared, without saving it. */
  preview: (appearance: Appearance | undefined) => void;
};

const ThemeContext = createContext<ThemeContextValue>();

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemeProvider is missing.");
  return context;
}

export function ThemeProvider(
  props: ParentProps<{ store?: AccountSettingsStore }>,
) {
  const [dark, setDark] = createSignal(false);
  const [appearance, setAppearance] = createSignal(defaultAppearance);
  const [store, setStore] = createSignal<AccountSettingsStore>();
  const [preview, setPreview] = createSignal<Appearance>();
  const theme = createMemo(() => {
    const shown = preview() ?? appearance();
    return resolveVariant(slotSource(shown, activeMode(shown.scheme, dark())));
  });

  onSettled(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setDark(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });

  createEffect(
    () => (props.store ? undefined : loadAccountId()),
    (id) => {
      const account = id ? holdAccountSettings(id) : undefined;
      const settings = props.store ?? account?.account.store;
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
