/** A tag's color: `#` and six lowercase hex digits. */
export type TagColor = `#${string}`;

/** The colors new tags start with. Any hex color is allowed after that. */
const defaultTagColors: readonly TagColor[] = [
  "#6b7280",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#3b82f6",
  "#a855f7",
  "#ec4899",
];

/** A new tag's color until someone picks one: stable for its name. */
export function defaultTagColor(name: string): TagColor {
  let hash = 0;
  for (const char of name.toLowerCase())
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return defaultTagColors[hash % defaultTagColors.length] ?? "#6b7280";
}

/**
 * A chip tinted with the tag's color. The text keeps the theme's foreground,
 * so any color stays readable in light and dark themes.
 */
export function tagChipStyle(color: string) {
  return {
    "background-color": `color-mix(in srgb, ${color} 18%, transparent)`,
    "box-shadow": `inset 0 0 0 1px color-mix(in srgb, ${color} 45%, transparent)`,
  };
}
