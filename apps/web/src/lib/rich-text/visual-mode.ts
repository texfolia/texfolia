export type VisualMode = "latex" | "markdown";

export function visualModeFor(filename: string): VisualMode | null {
  if (/\.(?:tex|ltx)$/i.test(filename)) return "latex";
  if (/\.(?:md|markdown)$/i.test(filename)) return "markdown";
  return null;
}
