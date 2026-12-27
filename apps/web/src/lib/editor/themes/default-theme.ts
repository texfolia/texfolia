import type { Appearance } from "./appearance";
import type { GeneratedFamily, ThemeFamily, ThemeVariant } from "./catalog";
import type { ChosenThemes } from "./themes";

const family: GeneratedFamily = {
  id: "texfolia",
  name: "Texfolia",
  variants: [
    {
      id: "texfolia/light",
      label: "Light",
      mode: "light",
      colors: {
        background: "#ffffff",
        foreground: "#0a0a0a",
        primary: "#0a0a0a",
        primaryForeground: "#ffffff",
        muted: "#f6f6f6",
        mutedForeground: "#606060",
        accent: "#efefef",
        border: "#e4e4e4",
        input: "#d2d2d2",
        ring: "#5c5c5c",
        keyword: "#d73a49",
        type: "#6f42c1",
        variable: "#005cc5",
        string: "#032f62",
        property: "#005cc5",
        number: "#005cc5",
        comment: "#6a737d",
      },
    },
    {
      id: "texfolia/dark",
      label: "Dark",
      mode: "dark",
      colors: {
        background: "#080808",
        foreground: "#fafafa",
        primary: "#fafafa",
        primaryForeground: "#080808",
        muted: "#161616",
        mutedForeground: "#a3a3a3",
        accent: "#262626",
        border: "#242424",
        input: "#333333",
        ring: "#a3a3a3",
        keyword: "#f97583",
        type: "#b392f0",
        variable: "#79b8ff",
        string: "#9ecbff",
        property: "#79b8ff",
        number: "#79b8ff",
        comment: "#6a737d",
      },
    },
  ],
};

/** Apart from the catalog, so that a page can show it without the others. */
export const defaultFamily = family as ThemeFamily;

const [light, dark] = defaultFamily.variants as [ThemeVariant, ThemeVariant];
export const defaultThemes: ChosenThemes = { light, dark };

export const defaultVariants = { light: light.id, dark: dark.id };

export const defaultAppearance: Appearance = {
  scheme: "system",
  ...defaultVariants,
};
