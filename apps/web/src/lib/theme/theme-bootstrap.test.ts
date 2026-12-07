import { expect, test } from "bun:test";

import {
  appearanceStorageKey,
  catalogTheme,
  resolveTheme,
  themeCatalog,
} from "#/lib/editor/themes/themes";

import {
  appearanceSnapshot,
  isAppPath,
  themeBootstrap,
} from "./theme-bootstrap";

const githubLightBackground = catalogTheme("githubLight").settings.background;
const githubDarkBackground = catalogTheme("githubDark").settings.background;

function boot({
  raw,
  dark = false,
  userId = "alice",
  unavailable = false,
}: {
  raw: unknown;
  dark?: boolean;
  userId?: string;
  unavailable?: boolean;
}) {
  const values = new Map<string, string>();
  const classes = new Set<string>();
  const document = {
    documentElement: {
      style: {
        colorScheme: "",
        setProperty: (key: string, value: string) => values.set(key, value),
      },
      classList: {
        toggle: (key: string, add: boolean) =>
          add ? classes.add(key) : classes.delete(key),
      },
    },
  };
  // oxlint-disable-next-line typescript/no-implied-eval -- The script under test.
  // oxlint-disable-next-line no-new-func, no-implied-eval -- Runs the inline bootstrap script as the page would.
  new Function(
    "localStorage",
    "matchMedia",
    "document",
    themeBootstrap(userId),
  )(
    {
      getItem: (key: string) => {
        if (unavailable) throw new Error("Unavailable");
        return key === appearanceStorageKey("alice")
          ? JSON.stringify(raw)
          : null;
      },
    },
    () => ({ matches: dark }),
    document,
  );
  return { values, classes };
}

test("bootstrap accepts every catalog snapshot including rgba and transparent", () => {
  for (const definition of themeCatalog) {
    const theme = resolveTheme(definition);
    const result = boot({
      raw: {
        selection: { kind: "theme", id: definition.id },
        preview: appearanceSnapshot(theme),
      },
      dark: definition.mode !== "dark",
    });

    expect(Object.fromEntries(result.values)).toEqual(theme.variables);
    expect(result.classes.has("dark")).toBe(theme.mode === "dark");
  }
  const theme = resolveTheme(catalogTheme("dracula"));
  const result = boot({
    raw: {
      selection: { kind: "theme", id: "dracula" },
      preview: {
        ...appearanceSnapshot(theme),
        variables: { ...theme.variables, "--selection": "transparent" },
      },
    },
  });

  expect(result.values.get("--selection")).toBe("transparent");
});

test("bootstrap shows a preview saved before newer variables existed", () => {
  for (const id of ["dracula", "solarizedLight"] as const) {
    const theme = resolveTheme(catalogTheme(id));
    const saved: Record<string, string> = { ...theme.variables };
    for (const key of ["--success", "--highlight", "--pdf-mark"])
      delete saved[key];
    const result = boot({
      raw: {
        selection: { kind: "theme", id },
        preview: { mode: theme.mode, variables: saved },
      },
      dark: theme.mode !== "dark",
    });

    expect(Object.fromEntries(result.values)).toEqual(theme.variables);
    expect(result.classes.has("dark")).toBe(theme.mode === "dark");
  }
  // Without its main colors, there is no theme to show.
  const result = boot({
    raw: {
      selection: { kind: "theme", id: "dracula" },
      preview: { mode: "dark", variables: { "--border": "#fff" } },
    },
  });

  expect(result.values.get("--background")).toBe(githubLightBackground);
});

test("bootstrap rejects unsafe CSS, unknown selections, and invalid snapshots", () => {
  const theme = resolveTheme(catalogTheme("dracula"));
  for (const color of [
    "url(https://evil.test)",
    "#fff; background:red",
    "var(--secret)",
    "rgba(0,0,0,1); color:red",
    "color-mix(in srgb, #fff 10%, url(x))",
    "#12345",
    "expression(alert(1))",
  ]) {
    const result = boot({
      raw: {
        selection: { kind: "theme", id: "dracula" },
        preview: {
          ...appearanceSnapshot(theme),
          variables: {
            ...theme.variables,
            "--background": color,
            "--arbitrary": "#abc",
          },
        },
      },
    });

    expect(result.values.get("--background")).toBe(githubLightBackground);
    expect(result.values.has("--arbitrary")).toBe(false);
  }
  for (const selection of [
    { kind: "theme", id: "missing" },
    { kind: "imported" },
    { kind: "system" },
  ]) {
    expect(
      boot({
        raw: { selection, preview: appearanceSnapshot(theme) },
      }).values.get("--background"),
    ).toBe(githubLightBackground);
  }

  expect(boot({ raw: null, dark: true }).values.get("--background")).toBe(
    githubDarkBackground,
  );
  expect(
    boot({ raw: null, unavailable: true }).values.get("--background"),
  ).toBe(githubLightBackground);
  expect(
    boot({
      raw: {
        selection: { kind: "theme", id: "dracula" },
        preview: appearanceSnapshot(theme),
      },
      userId: "bob",
    }).values.get("--background"),
  ).toBe(githubLightBackground);
  expect(themeBootstrap(null)).toBe("");
  expect(themeBootstrap("</script><script>alert(1)</script>")).not.toContain(
    "</script>",
  );
});

test("only authenticated app paths receive account themes", () => {
  for (const path of [
    "/projects",
    "/projects/",
    "/settings",
    "/settings/preferences",
    "/settings/ai",
    "/project/123",
    "/accept-invitation/123",
  ])
    expect(isAppPath(path)).toBe(true);
  for (const path of [
    "/",
    "/templates",
    "/templates/thesis",
    "/pricing",
    "/docs",
    "/blog",
    "/privacy",
    "/login",
  ])
    expect(isAppPath(path)).toBe(false);
});
