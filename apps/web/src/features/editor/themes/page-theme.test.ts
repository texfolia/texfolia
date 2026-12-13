import { expect, test } from "bun:test";

import { applyPageTheme, pageThemeProperties } from "./page-theme";
import { catalogTheme, resolveTheme } from "./themes";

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

test("a theme's tokens drive ui-sdk's tokens", () => {
  const theme = resolveTheme(catalogTheme("dracula"));
  const properties = pageThemeProperties(theme);

  expect(properties["--background"]).toBe("#282a36");
  expect(properties["--ui-background"]).toBe("var(--background)");
  expect(properties["--ui-muted-foreground"]).toBe("var(--muted-foreground)");
});

test("the same theme resolves to the same tokens", () => {
  expect(resolveTheme(catalogTheme("nord"))).toBe(
    resolveTheme(catalogTheme("nord")),
  );
});

test("applying a theme sets its tokens and mode, and cleanup removes them", () => {
  const root = fakeRoot();
  const clear = applyPageTheme(
    resolveTheme(catalogTheme("githubLight")),
    root as unknown as HTMLElement,
  );

  expect(root.properties.get("--background")).toBe("#fff");
  expect(root.properties.get("--ui-foreground")).toBe("var(--foreground)");
  expect(root.style.colorScheme).toBe("light");
  expect(root.dataset.theme).toBe("githubLight");

  clear();

  expect(root.properties.size).toBe(0);
  expect(root.dataset.theme).toBeUndefined();
});
