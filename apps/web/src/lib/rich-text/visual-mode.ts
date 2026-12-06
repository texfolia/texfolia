/**
 * Files the visual editor can open; other files stay in source mode. Kept
 * apart from the formats, so asking does not load the editor's parsers.
 */
export function hasVisualMode(filename: string) {
  return /\.(?:tex|ltx)$/i.test(filename);
}
