/** What to look for, or why it is not a regular expression. */
export function searchPattern(
  query: string,
  { regex, caseSensitive }: { regex: boolean; caseSensitive: boolean },
) {
  const source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return { pattern: new RegExp(source, caseSensitive ? "g" : "gi") };
  } catch (cause) {
    return {
      error: cause instanceof Error ? cause.message : "Invalid search pattern.",
    };
  }
}

export type MatchingLine = {
  line: number;
  /** The text to show, where every odd part is a match. */
  parts: string[];
};

/** Room before the first match, so that it shows in a narrow panel. */
const lead = 24;

/** The lines with a match, starting shortly before it. */
export function matchingLines(text: string, pattern: RegExp) {
  return text.split("\n").flatMap((line, index): MatchingLine[] => {
    const parts: string[] = [];
    let at = 0;
    for (const { 0: match, index: from } of line.matchAll(pattern)) {
      if (!match) continue;
      parts.push(line.slice(at, from), match);
      at = from + match.length;
    }
    if (!parts.length) return [];
    const before = parts[0]!.trimStart();
    parts[0] = before.length > lead ? `…${before.slice(-lead)}` : before;
    return [{ line: index + 1, parts: [...parts, line.slice(at).trimEnd()] }];
  });
}
