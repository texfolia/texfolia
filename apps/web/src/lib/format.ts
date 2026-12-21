export function getInitials(name: string | null | undefined): string {
  return (
    (name || "U")
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U"
  );
}
