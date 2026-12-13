import * as v from "valibot";

import { catalogTheme, isThemeId, type ThemeId } from "./themes";

const themeIdSchema = v.custom<ThemeId>(isThemeId);

export const appearanceSchema = v.object({
  selection: v.variant("kind", [
    v.object({ kind: v.literal("system") }),
    v.object({ kind: v.literal("theme"), id: themeIdSchema }),
  ]),
  pdfMode: v.optional(v.picklist(["original", "match"]), "original"),
});
export type Appearance = v.InferOutput<typeof appearanceSchema>;
export const defaultAppearance: Appearance = {
  selection: { kind: "system" },
  pdfMode: "original",
};
// A saved appearance. A theme since removed from the catalog falls back to the
// system theme, keeping the PDF mode.
export function parseSavedAppearance(value: unknown): Appearance {
  const saved = v.safeParse(
    v.object({
      selection: v.unknown(),
      pdfMode: appearanceSchema.entries.pdfMode,
    }),
    value,
  );
  if (!saved.success) return defaultAppearance;
  const current = v.safeParse(
    appearanceSchema.entries.selection,
    saved.output.selection,
  );
  return {
    pdfMode: saved.output.pdfMode,
    selection: current.success ? current.output : defaultAppearance.selection,
  };
}

export function selectedTheme(
  selection: Appearance["selection"],
  dark: boolean,
) {
  return catalogTheme(
    selection.kind === "system"
      ? dark
        ? "githubDark"
        : "githubLight"
      : selection.id,
  );
}
