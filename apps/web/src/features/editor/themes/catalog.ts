import { generatedFamilies } from "./catalog.generated";
import type { Mode, Palette, RoleKey } from "./roles";

export type VariantId = string & { readonly brand: "VariantId" };
export type CustomId = `custom/${Mode}`;
export type SlotId = VariantId | CustomId;

export type VariantColors = Partial<Palette> &
  Pick<Palette, "background" | "foreground">;

export type ThemeVariant = {
  id: VariantId;
  label: string;
  mode: Mode;
  colors: VariantColors;
};

export type ThemeFamily = {
  id: string;
  name: string;
  variants: readonly ThemeVariant[];
};

/** The generated file's shape, before its strings are trusted as ids and colors. */
export type GeneratedFamily = {
  id: string;
  name: string;
  variants: readonly (Omit<ThemeVariant, "id" | "colors"> & {
    id: string;
    colors: Partial<Record<RoleKey, string>> &
      Record<"background" | "foreground", string>;
  })[];
};

/** Texfolia first, then alphabetical. The generator's tests check every color. */
export const themeFamilies = generatedFamilies as readonly ThemeFamily[];

const variants = new Map(
  themeFamilies.flatMap((family) =>
    family.variants.map(
      (variant) => [variant.id, { family, variant }] as const,
    ),
  ),
);

export function isVariantId(value: unknown): value is VariantId {
  return typeof value === "string" && variants.has(value as VariantId);
}

export function isCustomId(value: unknown): value is CustomId {
  return value === "custom/light" || value === "custom/dark";
}

export function presetVariant(id: VariantId): ThemeVariant {
  const entry = variants.get(id);
  if (!entry) throw new Error(`Unknown theme variant: ${id}`);
  return entry.variant;
}

export function variantFamily(id: VariantId): ThemeFamily {
  return variants.get(id)!.family;
}

/** A variant's name on its own, like "GitHub" or "Catppuccin Mocha". */
export function variantName(id: VariantId) {
  const { family, variant } = variants.get(id)!;
  return family.variants.length > 1 &&
    variant.label !== "Light" &&
    variant.label !== "Dark"
    ? `${family.name} ${variant.label}`
    : family.name;
}

export const defaultVariants: Record<Mode, VariantId> = {
  light: "texfolia/light" as VariantId,
  dark: "texfolia/dark" as VariantId,
};
