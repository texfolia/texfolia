import { parseSavedAppearance } from "./appearance";
import { defaultAppearance } from "./default-theme";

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
