import { getRequestEvent } from "@solidjs/web";
import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onSettled,
  useContext,
  type ParentProps,
} from "solid-js";

import { loadAccountId } from "~/data/flows";
import {
  activeMode,
  slotSource,
  type Appearance,
} from "~/lib/editor/themes/appearance";
import { pageThemeStyle } from "~/lib/editor/themes/page-theme";
import { initialAppearance } from "~/lib/editor/themes/theme-cookie";
import { resolveVariant, type ResolvedTheme } from "~/lib/editor/themes/themes";
import { holdAccountSettings } from "~/lib/settings/account-settings.browser";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";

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
  const initial = initialAppearance(
    typeof document === "undefined"
      ? (getRequestEvent()?.request.headers.get("cookie") ?? "")
      : document.cookie,
  );
  const [dark, setDark] = createSignal(
    typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [appearance, setAppearance] = createSignal(initial);
  const [store, setStore] = createSignal<AccountSettingsStore>();
  const [preview, setPreview] = createSignal<Appearance>();
  const shown = createMemo(() => preview() ?? appearance());
  const scheme = () => shown().scheme;
  const lightTheme = createMemo(() =>
    resolveVariant(slotSource(shown(), "light")),
  );
  const darkTheme = createMemo(() =>
    resolveVariant(slotSource(shown(), "dark")),
  );
  const theme = createMemo(() =>
    activeMode(scheme(), dark()) === "dark" ? darkTheme() : lightTheme(),
  );
  const style = createMemo(() => pageThemeStyle(lightTheme(), darkTheme()));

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
        if (settings?.isLoaded()) setAppearance(settings.get().appearance);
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
  createEffect(scheme, (value) => {
    const { dataset } = document.documentElement;
    dataset.colorScheme = value;
    return () => delete dataset.colorScheme;
  });
  createEffect(
    () => theme().id,
    (id) => {
      const { dataset } = document.documentElement;
      dataset.theme = id;
      return () => delete dataset.theme;
    },
  );

  return (
    <ThemeContext
      value={{ dark, theme, appearance, store, preview: setPreview }}
    >
      <style>{style()}</style>
      {props.children}
    </ThemeContext>
  );
}
