import {
  defaultAppearance,
  parseSavedAppearance,
  type Appearance,
} from "./appearance";

const themeCookie = "texfolia-theme=";

export function initialAppearance(cookies: string) {
  const value = cookies
    .split(/;\s*/)
    .find((part) => part.startsWith(themeCookie));
  if (value) {
    try {
      return parseSavedAppearance(
        JSON.parse(decodeURIComponent(value.slice(themeCookie.length))),
      );
    } catch {
      return defaultAppearance;
    }
  }
  return defaultAppearance;
}

export function appearanceCookie({ scheme, light, dark }: Appearance) {
  const value = encodeURIComponent(JSON.stringify({ scheme, light, dark }));
  return `${themeCookie}${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
