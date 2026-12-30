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
        primary: "#171717",
        primaryForeground: "#fafafa",
        muted: "#f5f5f5",
        mutedForeground: "#737373",
        accent: "#f5f5f5",
        accentForeground: "#171717",
        border: "#e5e5e5",
        input: "#e5e5e5",
        ring: "#a1a1a1",
        destructive: "#e7000b",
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
        background: "#0a0a0a",
        foreground: "#fafafa",
        primary: "#e5e5e5",
        primaryForeground: "#171717",
        muted: "#262626",
        mutedForeground: "#a1a1a1",
        accent: "#262626",
        accentForeground: "#fafafa",
        border: "#ffffff1a",
        input: "#ffffff26",
        ring: "#737373",
        destructive: "#ff6467",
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
