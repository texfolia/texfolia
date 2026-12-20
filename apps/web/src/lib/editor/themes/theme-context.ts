import { getContext, setContext } from "svelte";

import type { Appearance } from "./appearance";
import type { ResolvedTheme } from "./themes";

export type ThemeContextValue = {
  readonly dark: boolean;
  readonly theme: ResolvedTheme;
  readonly appearance: Appearance;
  setAppearance: (next: Appearance) => void;
  preview: (next: Appearance | undefined) => void;
};

const THEME_CONTEXT_KEY = Symbol.for("texfolia-theme");

export function setThemeContext(value: ThemeContextValue) {
  return setContext(THEME_CONTEXT_KEY, value);
}

export function getThemeContext(): ThemeContextValue {
  const ctx = getContext<ThemeContextValue | undefined>(THEME_CONTEXT_KEY);
  if (!ctx) throw new Error("ThemeContext is missing.");
  return ctx;
}
