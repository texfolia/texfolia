import type { Scheme } from "./appearance";
import type { SlotId, VariantColors } from "./catalog";
import { type Mode, type Palette, roleList } from "./roles";

/** A preset, or a custom variant: a preset's colors with overrides. */
export type ThemeSource = {
  id: SlotId;
  mode: Mode;
  colors: VariantColors;
};

/** The themes a person chose for each mode. */
export type ChosenThemes = Record<Mode, ThemeSource>;

export type ResolvedTheme = {
  id: SlotId;
  mode: Mode;
  colors: Palette;
};

const resolved = new WeakMap<ThemeSource, ResolvedTheme>();

/** Every role's color, explicit ones first, the rest derived in role order. */
export function resolveVariant(source: ThemeSource): ResolvedTheme {
  let theme = resolved.get(source);
  if (!theme) {
    const colors = {} as Palette;
    for (const role of roleList)
      colors[role.key] =
        source.colors[role.key] ?? role.derive(colors, source.mode);
    theme = { id: source.id, mode: source.mode, colors };
    resolved.set(source, theme);
  }
  return theme;
}

export function activeMode(scheme: Scheme, systemDark: boolean): Mode {
  if (scheme !== "system") return scheme;
  return systemDark ? "dark" : "light";
}
