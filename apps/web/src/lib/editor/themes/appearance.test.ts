import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  type Appearance,
  appearanceSchema,
  chooseVariant,
  customSource,
  defaultAppearance,
  editCustom,
  exportTheme,
  importTheme,
  parseSavedAppearance,
  slotSource,
} from "./appearance";
import type { VariantId } from "./catalog";
import { hex } from "./color";
import { resolveVariant } from "./themes";

const id = (value: string) => value as VariantId;
const valid = (value: unknown) => v.safeParse(appearanceSchema, value).success;

test("new accounts follow the system with Texfolia light and dark", () => {
  expect(parseSavedAppearance(undefined)).toEqual({
    scheme: "system",
    light: id("texfolia/light"),
    dark: id("texfolia/dark"),
  });
});

test("the light slot only takes light themes, and the dark slot dark ones", () => {
  const base = { scheme: "dark", light: "github/light", dark: "dracula/dark" };

  expect(valid(base)).toBe(true);
  expect(valid({ ...base, light: "dracula/dark" })).toBe(false);
  expect(valid({ ...base, dark: "github/light" })).toBe(false);
  expect(valid({ ...base, dark: "missing/dark" })).toBe(false);
  expect(valid({ ...base, dark: "custom/dark" })).toBe(false);
  expect(valid({ ...base, light: "custom/dark" })).toBe(false);

  const custom = {
    light: { base: "github/light", colors: { accent: "#FF0000" } },
    dark: { base: "dracula/dark", colors: {} },
  };

  expect(valid({ ...base, dark: "custom/dark", custom })).toBe(true);
  expect(
    valid({
      ...base,
      custom: { ...custom, light: { base: "dracula/dark", colors: {} } },
    }),
  ).toBe(false);
  expect(
    valid({
      ...base,
      custom: {
        ...custom,
        dark: { base: "dracula/dark", colors: { accent: "red" } },
      },
    }),
  ).toBe(false);
  expect(
    valid({
      ...base,
      custom: {
        ...custom,
        dark: { base: "dracula/dark", colors: { glow: "#ffffff" } },
      },
    }),
  ).toBe(false);
  expect(
    v.parse(appearanceSchema, { ...base, dark: "custom/dark", custom }).custom
      ?.light.colors.accent,
  ).toBe(hex("#ff0000"));
});

test("a theme picked before light and dark were separate keeps its look", () => {
  const legacy = {
    githubDark: ["dark", "github/dark"],
    githubLight: ["light", "github/light"],
    dracula: ["dark", "dracula/dark"],
    nord: ["dark", "nord/dark"],
    gruvboxLight: ["light", "gruvbox/light"],
    gruvboxDark: ["dark", "gruvbox/dark"],
    solarizedLight: ["light", "solarized/light"],
    solarizedDark: ["dark", "solarized/dark"],
    tokyoNight: ["dark", "tokyo-night/night"],
    tokyoNightDay: ["light", "tokyo-night/day"],
    vscodeLight: ["light", "vs-code/light"],
    vscodeDark: ["dark", "vs-code/dark"],
    catppuccinLatte: ["light", "catppuccin/latte"],
    catppuccinFrappe: ["dark", "catppuccin/frappe"],
    catppuccinMacchiato: ["dark", "catppuccin/macchiato"],
    catppuccinMocha: ["dark", "catppuccin/mocha"],
    midnight: ["dark", "midnight/dark"],
    evergreen: ["dark", "evergreen/dark"],
    plum: ["dark", "plum/dark"],
    parchment: ["light", "parchment/light"],
    glacier: ["light", "glacier/light"],
    sage: ["light", "sage/light"],
  } as const;
  for (const [old, [mode, next]] of Object.entries(legacy)) {
    const saved = parseSavedAppearance({
      selection: { kind: "theme", id: old },
      pdfMode: "match",
    });

    expect(saved).toEqual({
      ...defaultAppearance,
      scheme: mode,
      [mode]: id(next),
    });
  }

  expect(parseSavedAppearance({ selection: { kind: "system" } })).toEqual(
    defaultAppearance,
  );
  expect(
    parseSavedAppearance({ selection: { kind: "theme", id: "removed" } }),
  ).toEqual(defaultAppearance);
});

test("a selected old custom theme becomes the custom variant of its mode", () => {
  const saved = parseSavedAppearance({
    selection: { kind: "custom", id: "custom-1" },
    customThemes: [
      {
        id: "custom-1",
        name: "Night",
        background: "#101010",
        foreground: "#EEEEEE",
        accent: "#ffcc88",
        syntax: "#aaddff",
      },
    ],
    pdfMode: "original",
  });

  expect(saved).toEqual({
    scheme: "dark",
    light: id("texfolia/light"),
    dark: "custom/dark",
    custom: {
      light: { base: id("texfolia/light"), colors: {} },
      dark: {
        base: id("texfolia/dark"),
        colors: {
          background: hex("#101010"),
          foreground: hex("#eeeeee"),
          primary: hex("#ffcc88"),
          keyword: hex("#aaddff"),
        },
      },
    },
  });
  expect(resolveVariant(slotSource(saved, "dark")).colors.keyword).toBe(
    hex("#aaddff"),
  );
});

test("picking a theme sets its mode's slot, and shows it unless following the system", () => {
  const system = chooseVariant(defaultAppearance, id("dracula/dark"));

  expect(system).toMatchObject({ scheme: "system", dark: id("dracula/dark") });

  const light = { ...defaultAppearance, scheme: "light" } satisfies Appearance;

  expect(chooseVariant(light, id("nord/dark"))).toMatchObject({
    scheme: "dark",
    light: id("texfolia/light"),
    dark: id("nord/dark"),
  });
});

test("custom variants start from the current picks and override single roles", () => {
  const start = chooseVariant(defaultAppearance, id("github/light"));
  const edited = editCustom(start, "light", (variant) => ({
    ...variant,
    colors: { ...variant.colors, accent: hex("#123456") },
  }));

  expect(edited.light).toBe("custom/light");
  expect(edited.custom?.light.base).toBe(id("github/light"));
  expect(edited.custom?.dark.base).toBe(id("texfolia/dark"));

  const colors = resolveVariant(slotSource(edited, "light")).colors;

  expect(colors.accent).toBe(hex("#123456"));
  expect(colors.keyword).toBe(
    resolveVariant(slotSource(start, "light")).colors.keyword,
  );
  expect(v.parse(appearanceSchema, JSON.parse(JSON.stringify(edited)))).toEqual(
    edited,
  );
});

test("an exported theme imports to the same colors on any account", () => {
  const edited = editCustom(
    chooseVariant(defaultAppearance, id("catppuccin/mocha")),
    "dark",
    (variant) => ({ ...variant, colors: { keyword: hex("#ff00ff") } }),
  );
  const palettes = {
    light: resolveVariant(customSource(edited.custom!.light, "light")).colors,
    dark: resolveVariant(customSource(edited.custom!.dark, "dark")).colors,
  };
  const custom = importTheme(exportTheme(palettes))!;

  expect(custom.light.base).toBe(id("texfolia/light"));
  expect(resolveVariant(customSource(custom.light, "light")).colors).toEqual(
    palettes.light,
  );
  expect(resolveVariant(customSource(custom.dark, "dark")).colors).toEqual(
    palettes.dark,
  );
  expect(importTheme("not json")).toBeUndefined();
  expect(
    importTheme('{"texfolia":"theme","version":2,"light":{},"dark":{}}'),
  ).toBeUndefined();
  expect(
    importTheme(
      '{"texfolia":"theme","version":1,"light":{"accent":"blue"},"dark":{}}',
    ),
  ).toBeUndefined();
});
