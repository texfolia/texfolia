import { createContext, type ReactNode, use, useMemo, useState } from "react";

import { useMediaQuery } from "#lib/media-query.ts";

import { activeMode, type Appearance, slotSource } from "./appearance.ts";
import { type ResolvedTheme, resolveVariant } from "./themes.ts";

interface ThemeContextValue {
  /** Whether the device prefers dark colors. */
  systemDark: boolean;
  appearance: Appearance;
  light: ResolvedTheme;
  dark: ResolvedTheme;
  /** The theme showing now. */
  theme: ResolvedTheme;
  /** Shows an appearance before it is saved, or the saved one again. */
  preview: (next: Appearance | undefined) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  appearance: saved,
  children,
}: {
  appearance: Appearance;
  children: ReactNode;
}) {
  const [previewed, preview] = useState<Appearance>();
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const appearance = previewed ?? saved;

  const value = useMemo(() => {
    const light = resolveVariant(slotSource(appearance, "light"));
    const dark = resolveVariant(slotSource(appearance, "dark"));
    const mode = activeMode(appearance.scheme, systemDark);
    const theme = mode === "dark" ? dark : light;
    return { systemDark, appearance, light, dark, theme, preview };
  }, [appearance, systemDark]);

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme() {
  const theme = use(ThemeContext);
  if (!theme) throw new Error("There is no theme here.");
  return theme;
}
