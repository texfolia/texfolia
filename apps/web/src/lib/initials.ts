export function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).slice(0, 2);
  return words.map(([first = ""]) => first.toUpperCase()).join("") || "U";
}
