import * as v from "valibot";

import {
  catalogTheme,
  contrast,
  isThemeId,
  type ThemeDefinition,
  type ThemeId,
} from "./themes";

const color = v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i));
const customId = v.custom<`custom-${string}`>(
  (id) => typeof id === "string" && /^custom-[a-f0-9-]{36}$/.test(id),
);
export const themeLimit = 12;
export const customThemeSchema = v.pipe(
  v.object({
    id: customId,
    name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(40)),
    background: color,
    foreground: color,
    accent: color,
    syntax: color,
  }),
  v.check((theme) => !lowContrast(theme)),
);

export type CustomTheme = v.InferOutput<typeof customThemeSchema>;

export function lowContrast(
  theme: Record<"background" | "foreground" | "accent" | "syntax", string>,
) {
  return (["foreground", "accent", "syntax"] as const).find(
    (key) => contrast(theme[key], theme.background) < 4.5,
  );
}

const selectionSchema = v.variant("kind", [
  v.object({ kind: v.literal("system") }),
  v.object({ kind: v.literal("theme"), id: v.custom<ThemeId>(isThemeId) }),
  v.object({ kind: v.literal("custom"), id: customId }),
]);
const customThemes = v.optional(
  v.pipe(
    v.array(customThemeSchema),
    v.maxLength(themeLimit),
    v.check(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
    ),
  ),
);
const pdfMode = v.optional(v.picklist(["original", "match"]), "original");

export const appearanceSchema = v.pipe(
  v.object({
    selection: selectionSchema,
    customThemes,
    pdfMode,
  }),
  v.check(
    ({ selection, customThemes }) =>
      selection.kind !== "custom" ||
      !!customThemes?.some((t) => t.id === selection.id),
  ),
);

export type Appearance = v.InferOutput<typeof appearanceSchema>;
export const defaultAppearance: Appearance = {
  selection: { kind: "system" },
  pdfMode: "original",
};

export function parseSavedAppearance(value: unknown): Appearance {
  const saved = v.safeParse(appearanceSchema, value);
  if (saved.success) return saved.output;
  const fallback = v.safeParse(v.object({ pdfMode, customThemes }), value);
  return fallback.success
    ? { ...fallback.output, selection: { kind: "system" } }
    : defaultAppearance;
}

const definitions = new WeakMap<CustomTheme, ThemeDefinition>();
export function customDefinition(theme: CustomTheme): ThemeDefinition {
  let definition = definitions.get(theme);
  if (!definition) {
    const { id, name, background, foreground, accent, syntax } = theme;
    definition = {
      id,
      name,
      mode:
        contrast("#fff", background) > contrast("#000", background)
          ? "dark"
          : "light",
      settings: { background, foreground, caret: accent, syntax },
    };
    definitions.set(theme, definition);
  }
  return definition;
}

export function selectedTheme(
  selection: Appearance["selection"],
  dark: boolean,
  custom: readonly CustomTheme[] = [],
): ThemeDefinition {
  if (selection.kind === "theme") return catalogTheme(selection.id);
  if (selection.kind === "custom") {
    const theme = custom.find((item) => item.id === selection.id);
    if (theme) return customDefinition(theme);
  }
  return catalogTheme(dark ? "githubDark" : "githubLight");
}

function fullHex(color: string) {
  return color.length === 4 ? color.replace(/[a-f0-9]/gi, "$&$&") : color;
}

export function copyPalette(theme: ThemeDefinition): CustomTheme {
  const { background, foreground, caret, syntax } = theme.settings;
  const fallback =
    contrast("#fff", background) > contrast("#000", background)
      ? "#ffffff"
      : "#000000";
  const text =
    contrast(foreground, background) >= 4.5 ? fullHex(foreground) : fallback;
  const accent =
    caret && contrast(caret, background) >= 4.5 ? fullHex(caret) : text;
  return {
    id: `custom-${crypto.randomUUID()}`,
    name: `${theme.name} copy`.slice(0, 40),
    background: fullHex(background),
    foreground: text,
    accent,
    syntax: fullHex(syntax),
  };
}
