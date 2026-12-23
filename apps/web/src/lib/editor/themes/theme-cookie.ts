import { defaultAppearance, parseSavedAppearance } from "./appearance";

export const themeCookie = "texfolia-theme";

export function initialAppearance(value: string | undefined) {
  if (value) {
    try {
      return parseSavedAppearance(JSON.parse(value));
    } catch {
      return defaultAppearance;
    }
  }
  return defaultAppearance;
}
