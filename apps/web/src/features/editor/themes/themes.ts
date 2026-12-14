import { themeCatalog as catalog, type ThemeId } from "./theme-catalog";

export type { ThemeId };

type ThemeSettings = {
  background: string;
  foreground: string;
  caret?: string;
  syntax: string;
  string?: string;
  number?: string;
  selection?: string;
  selectionMatch?: string;
  lineHighlight?: string;
  gutterBackground?: string;
  gutterForeground?: string;
  gutterActiveForeground?: string;
  gutterBorder?: string;
};
export type ThemeDefinition = {
  id: ThemeId | `custom-${string}`;
  name: string;
  mode: "light" | "dark";
  settings: ThemeSettings;
};

export const themeCatalog: readonly (ThemeDefinition & { id: ThemeId })[] =
  catalog;

const themesById = new Map<string, ThemeDefinition>(
  themeCatalog.map((theme) => [theme.id, theme]),
);
export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && themesById.has(value);
}

export function catalogTheme(id: ThemeId) {
  const theme = themesById.get(id);
  if (!theme) throw new Error(`Missing theme settings: ${id}`);
  return theme;
}

export const appearanceStorageKey = (userId: string) =>
  `texfolia.appearance.v2:${userId}`;

/** WCAG contrast ratio of two hex colors (#rgb, #rrggbb, alpha ignored). */
export function contrast(a: string, b: string) {
  const luminance = (color: string) => {
    const hex = color.slice(1);
    const digits = hex.length < 6 ? hex.replace(/./g, "$&$&") : hex;
    const [red, green, blue] = [0, 2, 4].map((at) => {
      const value = Number.parseInt(digits.slice(at, at + 2), 16) / 255;
      return value <= 0.03928
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

const resolvedThemes = new WeakMap<
  ThemeDefinition,
  ReturnType<typeof computeTheme>
>();

/**
 * The app's semantic tokens for a theme, from its editor colors. The same
 * theme gives the same object, so the editor and the page share it.
 */
export function resolveTheme(definition: ThemeDefinition) {
  let theme = resolvedThemes.get(definition);
  if (!theme) {
    theme = computeTheme(definition);
    resolvedThemes.set(definition, theme);
  }
  return theme;
}

function computeTheme(definition: ThemeDefinition) {
  const { id, settings, mode, name } = definition;
  const bg = settings.background;
  const fg = settings.foreground;
  const mix = (amount: number) => `color-mix(in srgb, ${fg} ${amount}%, ${bg})`;
  const ratio = contrast(fg, bg);
  const surface = ratio < 5.5 ? bg : mix(4);
  // UIW gutterBorder can be a border shorthand or transparent. Keep workspace boundaries visible.
  const gutterBorder = settings.gutterBorder?.match(/#[\da-f]{3,8}\b/i)?.[0];
  const border = gutterBorder ?? mix(18);
  const accent = mix(12);
  const mutedText = ratio >= 10 ? mix(76) : ratio >= 7 ? mix(90) : fg;
  const ring =
    settings.caret && contrast(settings.caret, bg) >= 3 ? settings.caret : fg;
  // The brand accent is text-sized, so it must read on bg (WCAG AA). Some
  // carets (Solarized) are too faint for that, and those themes use fg.
  const brand =
    settings.caret && contrast(settings.caret, bg) >= 4.5 ? settings.caret : fg;
  const status = (light: string, dark: string) => {
    const color = mode === "dark" ? dark : light;
    return contrast(color, bg) >= 4.5 ? color : fg;
  };
  const variables = {
    "--background": bg,
    "--foreground": fg,
    "--card": surface,
    "--card-foreground": fg,
    "--popover": surface,
    "--popover-foreground": fg,
    "--primary": brand,
    "--primary-foreground": bg,
    "--syntax": settings.syntax,
    "--brand": brand,
    "--brand-foreground": bg,
    "--secondary": surface,
    "--secondary-foreground": fg,
    "--muted": surface,
    "--muted-foreground": mutedText,
    "--accent": accent,
    "--accent-foreground": fg,
    "--destructive": status("#b42318", "#f48771"),
    "--success": status("#1a7f37", "#3fb950"),
    "--warning": status("#875900", "#d29922"),
    "--info": status("#0961cc", "#58a6ff"),
    // Marks text that has comments, behind the text itself.
    "--highlight": "#f59e0b",
    "--border": border,
    "--input": ratio >= 10 ? mix(60) : mix(85),
    "--input-foreground": fg,
    "--input-placeholder": mutedText,
    "--panel-background": bg,
    "--ring": ring,
    "--sidebar": surface,
    "--sidebar-foreground": fg,
    "--sidebar-primary": brand,
    "--sidebar-primary-foreground": bg,
    "--sidebar-accent": accent,
    "--sidebar-accent-foreground": fg,
    "--sidebar-border": border,
    "--sidebar-ring": ring,
    "--activity-background": surface,
    "--activity-foreground": fg,
    "--status-background": surface,
    "--status-foreground": fg,
    "--tab-active-background": bg,
    "--tab-active-foreground": fg,
    "--tab-inactive-background": surface,
    "--tab-inactive-foreground": mutedText,
    "--tab-border": border,
    "--tab-header": surface,
    "--selection":
      settings.selection ?? `color-mix(in srgb, ${brand} 25%, ${bg})`,
    "--selection-foreground": fg,
    "--overlay": "rgba(0, 0, 0, 0.1)",
    "--pdf-surround": mix(9),
    "--pdf-original-surround": "#e4e4e7",
    "--pdf-original-background": "#ffffff",
    "--pdf-original-foreground": "#242424",
    // Search results, over pages that are white whatever the theme.
    "--pdf-mark": "#ffdf2080",
    "--pdf-mark-current": "#ff690099",
  };
  return { id, name, mode, variables, settings };
}
