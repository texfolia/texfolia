import { expect, test } from "bun:test";

import { presetVariant, type VariantId } from "./catalog";
import { applyPageTheme, pageThemeProperties } from "./page-theme";
import { resolveVariant } from "./themes";

const theme = (id: string) => resolveVariant(presetVariant(id as VariantId));

function fakeRoot() {
  const properties = new Map<string, string>();
  return {
    properties,
    dataset: {} as Record<string, string>,
    style: {
      colorScheme: "",
      setProperty: (name: string, value: string) => properties.set(name, value),
      removeProperty: (name: string) => {
        properties.delete(name);
        return "";
      },
    },
  };
}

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

test("applying a theme sets its tokens and mode, and cleanup removes them", () => {
  const root = fakeRoot();
  const clear = applyPageTheme(
    theme("github/light"),
    root as unknown as HTMLElement,
  );

  expect(root.properties.get("--background")).toBe("#ffffff");
  expect(root.properties.get("--ui-foreground")).toBe("var(--foreground)");
  expect(root.style.colorScheme).toBe("light");
  expect(root.dataset.theme).toBe("github/light");

  clear();

  expect(root.properties.size).toBe(0);
  expect(root.dataset.theme).toBeUndefined();
});
