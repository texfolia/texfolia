import { expect, test } from "bun:test";

import { parseSavedAppearance, slotSource } from "./appearance";
import { presetVariant, type VariantId } from "./catalog";
import { hex } from "./color";
import { pageThemeProperties, pageThemeStyle } from "./page-theme";
import { appearanceCookie, initialAppearance } from "./theme-cookie";
import { resolveVariant } from "./themes";

const theme = (id: string) => resolveVariant(presetVariant(id as VariantId));

test("a theme's roles become the app's tokens, which drive ui-sdk's", () => {
  const dracula = theme("dracula/dark");
  const properties = pageThemeProperties(dracula);

  expect(properties["--background"]).toBe("#282a36");
  expect(properties["--primary"]).toBe(dracula.colors.primary);
  expect(properties["--muted-foreground"]).toBe(dracula.colors.mutedForeground);
  expect(properties["--pdf-surround"]).toMatch(/^#[0-9a-f]{6}$/);
  expect(properties["--ui-background"]).toBe("var(--background)");
  expect(properties["--ui-muted-foreground"]).toBe("var(--muted-foreground)");
});

test("the page stylesheet gives the browser both preset palettes", () => {
  const style = pageThemeStyle(theme("github/light"), theme("dracula/dark"));

  expect(style).toContain("--background:light-dark(#ffffff,#282a36)");
  expect(style).toContain("--ui-foreground:var(--foreground)");
});

test("a saved custom palette survives the first-paint cookie", () => {
  const appearance = parseSavedAppearance({
    scheme: "dark",
    light: "github/light",
    dark: "custom/dark",
    custom: {
      light: { base: "github/light", colors: {} },
      dark: { base: "dracula/dark", colors: { background: "#123456" } },
    },
  });
  const initial = initialAppearance(appearanceCookie(appearance));

  expect(initial.dark).toBe("custom/dark");
  expect(resolveVariant(slotSource(initial, "dark")).colors.background).toBe(
    hex("#123456"),
  );
});
