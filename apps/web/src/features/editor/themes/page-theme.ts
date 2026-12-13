import type { resolveTheme } from "./themes";

type ResolvedTheme = ReturnType<typeof resolveTheme>;

/** ui-sdk's tokens, each following one of the app's semantic tokens. */
const uiTokens = {
  "--ui-background": "--background",
  "--ui-foreground": "--foreground",
  "--ui-muted": "--muted",
  "--ui-muted-foreground": "--muted-foreground",
  "--ui-border": "--border",
  "--ui-input": "--input",
  "--ui-primary": "--primary",
  "--ui-primary-foreground": "--primary-foreground",
  "--ui-destructive": "--destructive",
  "--ui-ring": "--ring",
  "--ui-overlay": "--overlay",
} as const;

/** Every custom property a theme sets on the page. */
export function pageThemeProperties(
  theme: ResolvedTheme,
): Record<string, string> {
  return {
    ...theme.variables,
    ...Object.fromEntries(
      Object.entries(uiTokens).map(([ui, token]) => [ui, `var(${token})`]),
    ),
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
