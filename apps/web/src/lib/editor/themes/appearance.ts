import * as v from "valibot";

import {
  type CustomId,
  defaultVariants,
  isCustomId,
  isVariantId,
  presetVariant,
  type SlotId,
  type VariantId,
} from "./catalog";
import { contrast, type Hex, hex, isHex } from "./color";
import { type Mode, type Palette, roleKeys } from "./roles";
import type { ThemeSource } from "./themes";

export type Scheme = "system" | Mode;

const hexSchema = v.pipe(
  v.string(),
  v.toLowerCase(),
  v.check((value) => isHex(value)),
  v.transform((value) => value as Hex),
);
const colorsSchema = v.record(v.picklist(roleKeys), hexSchema);
const preset = (mode: Mode) =>
  v.custom<VariantId>(
    (id) => isVariantId(id) && presetVariant(id).mode === mode,
  );
const slot = (mode: Mode) =>
  v.union([preset(mode), v.literal(`custom/${mode}` satisfies CustomId)]);
const customVariant = (mode: Mode) =>
  v.object({ base: preset(mode), colors: colorsSchema });

const currentSchema = v.pipe(
  v.object({
    scheme: v.picklist(["system", "light", "dark"]),
    light: slot("light"),
    dark: slot("dark"),
    custom: v.optional(
      v.object({ light: customVariant("light"), dark: customVariant("dark") }),
    ),
  }),
  v.check(
    (appearance) =>
      !!appearance.custom ||
      (!isCustomId(appearance.light) && !isCustomId(appearance.dark)),
  ),
);

export type Appearance = v.InferOutput<typeof currentSchema>;
export type CustomVariant = NonNullable<Appearance["custom"]>[Mode];

export const defaultAppearance: Appearance = {
  scheme: "system",
  light: defaultVariants.light,
  dark: defaultVariants.dark,
};

const legacyIds: Record<string, string> = {
  dracula: "dracula/dark",
  githubDark: "github/dark",
  githubLight: "github/light",
  gruvboxDark: "gruvbox/dark",
  gruvboxLight: "gruvbox/light",
  nord: "nord/dark",
  solarizedDark: "solarized/dark",
  solarizedLight: "solarized/light",
  tokyoNight: "tokyo-night/night",
  tokyoNightDay: "tokyo-night/day",
  vscodeDark: "vs-code/dark",
  vscodeLight: "vs-code/light",
  catppuccinLatte: "catppuccin/latte",
  catppuccinFrappe: "catppuccin/frappe",
  catppuccinMacchiato: "catppuccin/macchiato",
  catppuccinMocha: "catppuccin/mocha",
  midnight: "midnight/dark",
  evergreen: "evergreen/dark",
  plum: "plum/dark",
  parchment: "parchment/light",
  glacier: "glacier/light",
  sage: "sage/light",
};

/** Saved before light and dark had their own themes: one pick, 4-color customs. */
const legacySchema = v.pipe(
  v.object({
    selection: v.object({
      kind: v.picklist(["system", "theme", "custom"]),
      id: v.optional(v.string()),
    }),
    customThemes: v.optional(
      v.array(
        v.object({
          id: v.string(),
          background: hexSchema,
          foreground: hexSchema,
          accent: hexSchema,
          syntax: hexSchema,
        }),
      ),
    ),
  }),
  v.transform(({ selection, customThemes }): Appearance => {
    const id = legacyIds[selection.id ?? ""];
    if (selection.kind === "theme" && isVariantId(id)) {
      const mode = presetVariant(id).mode;
      return { ...defaultAppearance, scheme: mode, [mode]: id };
    }
    const theme = customThemes?.find((item) => item.id === selection.id);
    if (selection.kind !== "custom" || !theme) return defaultAppearance;
    const white = hex("#ffffff");
    const mode: Mode =
      contrast(white, theme.background) >
      contrast(hex("#000000"), theme.background)
        ? "dark"
        : "light";
    const { background, foreground, accent, syntax } = theme;
    return {
      ...defaultAppearance,
      scheme: mode,
      [mode]: `custom/${mode}`,
      custom: {
        ...seedCustom(defaultAppearance),
        [mode]: {
          base: defaultVariants[mode],
          colors: { background, foreground, primary: accent, keyword: syntax },
        },
      },
    };
  }),
);

export const appearanceSchema = v.union([currentSchema, legacySchema]);

export function parseSavedAppearance(value: unknown): Appearance {
  const saved = v.safeParse(appearanceSchema, value);
  return saved.success ? saved.output : defaultAppearance;
}

export function slotMode(id: SlotId): Mode {
  if (isCustomId(id)) return id === "custom/light" ? "light" : "dark";
  return presetVariant(id).mode;
}

export function activeMode(scheme: Scheme, systemDark: boolean): Mode {
  if (scheme !== "system") return scheme;
  return systemDark ? "dark" : "light";
}

/** The custom variants, or, before there are any, ones that start from the current picks. */
export function seedCustom(
  appearance: Appearance,
): NonNullable<Appearance["custom"]> {
  if (appearance.custom) return appearance.custom;
  const start = (mode: Mode) => {
    const id = appearance[mode];
    return {
      base: isCustomId(id) ? defaultVariants[mode] : id,
      colors: {},
    };
  };
  return { light: start("light"), dark: start("dark") };
}

const customSources = new WeakMap<CustomVariant, ThemeSource>();

export function customSource(custom: CustomVariant, mode: Mode): ThemeSource {
  let source = customSources.get(custom);
  if (!source) {
    const base = presetVariant(custom.base);
    source = {
      id: `custom/${mode}`,
      mode,
      colors: { ...base.colors, ...custom.colors },
    };
    customSources.set(custom, source);
  }
  return source;
}

export function slotSource(appearance: Appearance, mode: Mode): ThemeSource {
  const id = appearance[mode];
  if (!isCustomId(id)) return presetVariant(id);
  return customSource(seedCustom(appearance)[mode], mode);
}

/** Uses a variant for its mode, and shows it now unless the scheme follows the system. */
export function chooseVariant(appearance: Appearance, id: SlotId): Appearance {
  const mode = slotMode(id);
  return {
    ...appearance,
    scheme: appearance.scheme === "system" ? "system" : mode,
    [mode]: id,
    custom: isCustomId(id) ? seedCustom(appearance) : appearance.custom,
  };
}

/** Changes one custom variant, and uses it for its mode. */
export function editCustom(
  appearance: Appearance,
  mode: Mode,
  change: (variant: CustomVariant) => CustomVariant,
): Appearance {
  const custom = seedCustom(appearance);
  return {
    ...appearance,
    [mode]: `custom/${mode}`,
    custom: { ...custom, [mode]: change(custom[mode]) },
  };
}

const themeFileSchema = v.object({
  texfolia: v.literal("theme"),
  version: v.literal(1),
  light: colorsSchema,
  dark: colorsSchema,
});

/** Both custom palettes in full, so a file stands alone on another account. */
export function exportTheme(palettes: Record<Mode, Palette>): string {
  return `${JSON.stringify(
    {
      texfolia: "theme",
      version: 1,
      light: palettes.light,
      dark: palettes.dark,
    },
    null,
    2,
  )}\n`;
}

/** The custom variants a theme file describes, or undefined when it isn't one. */
export function importTheme(
  text: string,
): NonNullable<Appearance["custom"]> | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const file = v.safeParse(themeFileSchema, json);
  if (!file.success) return undefined;
  return {
    light: { base: defaultVariants.light, colors: file.output.light },
    dark: { base: defaultVariants.dark, colors: file.output.dark },
  };
}
