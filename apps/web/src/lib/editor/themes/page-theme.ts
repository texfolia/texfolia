import { extreme, hex, mix, readable } from "./color";
import { roleList } from "./roles";
import type { ResolvedTheme } from "./themes";

export function usesWorkspaceTheme(pathname: string) {
  return /^\/(?:projects|project|settings)(?:\/|$)/.test(pathname);
}

/** Every custom property a theme sets on the page, as `styles.css` does. */
export function pageThemeProperties(
  theme: ResolvedTheme,
): Record<string, string> {
  const { background, foreground, ...colors } = theme.colors;
  const dark = theme.mode === "dark";
  const surface = (light: number, darkAmount: number) =>
    mix(foreground, background, dark ? darkAmount : light);
  const status = (lightColor: string, darkColor: string, minimum = 4.5) =>
    readable(
      hex(dark ? darkColor : lightColor),
      background,
      minimum,
      extreme(background),
    );
  const info = status("#0961cc", "#58a6ff");
  const success = status("#1a7f37", "#3fb950");
  // Yellow only marks things. Darkened enough to read as text, it turns brown.
  const warning = status("#bf8700", "#e3b341", 3);
  return {
    ...Object.fromEntries(
      roleList.flatMap((role) =>
        (role.vars ?? []).map((name) => [name, theme.colors[role.key]]),
      ),
    ),
    "--card": surface(0, 0.03),
    "--card-foreground": foreground,
    "--popover": surface(0, 0.045),
    "--popover-foreground": foreground,
    "--secondary": surface(0.07, 0.075),
    "--secondary-foreground": foreground,
    "--control": surface(0, 0.11),
    "--info": info,
    "--info-foreground": extreme(info),
    "--success": success,
    "--success-foreground": extreme(success),
    "--warning": warning,
    "--warning-foreground": extreme(warning),
    "--sidebar": surface(0.035, 0.02),
    "--sidebar-foreground": mix(foreground, colors.mutedForeground, 0.45),
    "--sidebar-primary": colors.primary,
    "--sidebar-primary-foreground": colors.primaryForeground,
    "--sidebar-accent": surface(0.08, 0.075),
    "--sidebar-accent-foreground": foreground,
    "--sidebar-border": colors.border,
    "--sidebar-ring": colors.ring,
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
