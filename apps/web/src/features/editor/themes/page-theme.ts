import { extreme, hex, mix, readable } from "./color";
import { roleList } from "./roles";
import type { ResolvedTheme } from "./themes";

/** ui-sdk's tokens, each following one of the app's semantic tokens. */
const uiTokens = {
  "--ui-background": "var(--background)",
  "--ui-foreground": "var(--foreground)",
  "--ui-muted": "var(--muted)",
  "--ui-muted-foreground": "var(--muted-foreground)",
  "--ui-border": "var(--border)",
  "--ui-input": "var(--input)",
  "--ui-primary": "var(--primary)",
  "--ui-primary-foreground": "var(--primary-foreground)",
  "--ui-destructive": "var(--destructive)",
  "--ui-ring": "var(--ring)",
  "--ui-overlay": "rgb(0 0 0 / 0.1)",
};

/** Every custom property a theme sets on the page. */
export function pageThemeProperties(
  theme: ResolvedTheme,
): Record<string, string> {
  const { background, foreground } = theme.colors;
  const fallback = extreme(background);
  const status = (light: string, dark: string) =>
    readable(
      hex(theme.mode === "dark" ? dark : light),
      background,
      4.5,
      fallback,
    );
  return {
    ...Object.fromEntries(
      roleList.flatMap((role) =>
        (role.vars ?? []).map((name) => [name, theme.colors[role.key]]),
      ),
    ),
    "--pdf-surround": mix(foreground, background, 0.09),
    "--warning": status("#875900", "#d29922"),
    "--success": status("#1a7f37", "#3fb950"),
    "--info": status("#0961cc", "#58a6ff"),
    "--highlight": "#f59e0b",
    ...uiTokens,
  };
}

/**
 * Gives the page a theme's semantic tokens, and points ui-sdk's tokens at
 * them, so components, Tailwind classes and the editor share its colors.
 * Inline on the root, they win over the stylesheet's defaults, which the
 * returned cleanup brings back.
 */
export function applyPageTheme(
  theme: ResolvedTheme,
  root: HTMLElement = document.documentElement,
) {
  const properties = pageThemeProperties(theme);
  for (const [name, value] of Object.entries(properties))
    root.style.setProperty(name, value);
  root.style.colorScheme = theme.mode;
  root.dataset.theme = theme.id;
  return () => {
    for (const name of Object.keys(properties)) root.style.removeProperty(name);
    root.style.removeProperty("color-scheme");
    delete root.dataset.theme;
  };
}
