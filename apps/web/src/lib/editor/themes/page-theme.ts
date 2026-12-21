import { extreme, hex, mix, readable } from "./color";
import { roleList } from "./roles";
import type { ResolvedTheme } from "./themes";

export function usesWorkspaceTheme(pathname: string) {
  return /^\/(?:projects|project|settings)(?:\/|$)/.test(pathname);
}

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
  "--card": "var(--background)",
  "--card-foreground": "var(--foreground)",
  "--secondary": "var(--muted)",
  "--secondary-foreground": "var(--foreground)",
  "--sidebar": "color-mix(in srgb, var(--background) 96%, var(--foreground))",
  "--sidebar-foreground": "var(--muted-foreground)",
  "--sidebar-accent": "var(--accent)",
  "--sidebar-accent-foreground": "var(--accent-foreground)",
  "--sidebar-border": "var(--border)",
  "--chrome": "var(--sidebar)",
  "--chrome-panel":
    "color-mix(in srgb, var(--background) 96%, var(--foreground))",
  "--chrome-status": "var(--sidebar)",
  "--hover": "var(--accent)",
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

export function pageThemeStyle(
  lightTheme: ResolvedTheme,
  darkTheme: ResolvedTheme,
): string {
  const light = pageThemeProperties(lightTheme);
  const dark = pageThemeProperties(darkTheme);
  const declarations = Object.entries(light).map(([name, value]) => {
    const darkValue = dark[name];
    return `${name}:${value === darkValue ? value : `light-dark(${value},${darkValue})`}`;
  });
  return `
    :root[data-color-scheme=system]{color-scheme:light dark}
    :root[data-color-scheme=light]{color-scheme:light}
    :root[data-color-scheme=dark]{color-scheme:dark}
    :root[data-color-scheme]{${declarations.join(";")}}
  `;
}
