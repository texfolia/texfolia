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

import { loadAccountId } from "~/data/auth/flows";
import {
  activeMode,
  slotSource,
  type Appearance,
} from "~/lib/editor/themes/appearance";
import {
  applyPageTheme,
  pageThemeProperties,
} from "~/lib/editor/themes/page-theme";
import type { Mode } from "~/lib/editor/themes/roles";
import { initialAppearance } from "~/lib/editor/themes/theme-cookie";
import { resolveVariant, type ResolvedTheme } from "~/lib/editor/themes/themes";
import { holdAccountSettings } from "~/lib/settings/account-settings.browser";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";

function initialColors(appearance: Appearance, mode: Mode) {
  const properties = pageThemeProperties(
    resolveVariant(slotSource(appearance, mode)),
  );
  return Object.entries({ "color-scheme": mode, ...properties })
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}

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
  const colors = (mode: Mode) => initialColors(initial, mode);
  const systemColors =
    initial.scheme === "system"
      ? `:root{${colors("light")}}@media(prefers-color-scheme: dark){:root{${colors("dark")}}}`
      : `:root{${colors(initial.scheme)}}`;
  const [dark, setDark] = createSignal(
    typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [appearance, setAppearance] = createSignal(initial);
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
