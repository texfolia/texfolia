import {
  keepPreviousData,
  queryOptions,
  useQuery,
} from "@tanstack/react-query";
import { createContext, type ReactNode, use, useMemo, useState } from "react";

import { useMediaQuery } from "#lib/media-query.ts";

import type { Appearance } from "./appearance.ts";
import { defaultThemes } from "./default-theme.ts";
import {
  activeMode,
  type ChosenThemes,
  type ResolvedTheme,
  resolveVariant,
} from "./themes.ts";

/**
 * The themes an appearance names. The server sends them with the page, so the
 * browser loads the catalog only to change them.
 */
export const chosenThemesQuery = (appearance: Appearance) =>
  queryOptions({
    queryKey: ["themes", appearance],
    queryFn: async (): Promise<ChosenThemes> => {
      const { slotSource } = await import("./appearance.ts");
      return {
        light: slotSource(appearance, "light"),
        dark: slotSource(appearance, "dark"),
      };
    },
    staleTime: Infinity,
  });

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
  const { data: themes = defaultThemes } = useQuery({
    ...chosenThemesQuery(appearance),
    placeholderData: keepPreviousData,
  });

  const value = useMemo(() => {
    const light = resolveVariant(themes.light);
    const dark = resolveVariant(themes.dark);
    const mode = activeMode(appearance.scheme, systemDark);
    const theme = mode === "dark" ? dark : light;
    return { systemDark, appearance, light, dark, theme, preview };
  }, [appearance, themes, systemDark]);

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme() {
  const theme = use(ThemeContext);
  if (!theme) throw new Error("There is no theme here.");
  return theme;
}
