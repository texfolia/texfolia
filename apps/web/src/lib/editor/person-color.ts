/** Each reads as a caret on light and dark, and as a background to white text. */
const colors = [
  "#dc2626",
  "#b45309",
  "#4d7c0f",
  "#0f766e",
  "#2563eb",
  "#9333ea",
  "#db2777",
];

/** A person has the same color for everyone, in every file. */
export function personColor(userId: string) {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length]!;
}
