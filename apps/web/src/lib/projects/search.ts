export type ProjectSearchEdit = {
  from: number;
  to: number;
  insert: string;
};

export type ProjectSearchMatch = {
  path: string;
  line: number;
  column: number;
  /** UTF-16 offsets of the match within the full file text. */
  from: number;
  to: number;
  /** The matched text. */
  match: string;
  /** The substituted text when `replacement` is provided. */
  replacement?: string;
  /** The matched line, trimmed around the match when it is long. */
  preview: string;
  /** Match offsets within `preview`. */
  start: number;
  end: number;
};

export type ProjectSearchResult = {
  files: { path: string; matches: ProjectSearchMatch[] }[];
  total: number;
  truncated: boolean;
  error?: string;
};

export type ProjectSearchOptions = {
  matchCase?: boolean;
  regex?: boolean;
  limit?: number;
  replacement?: string;
};

const previewContext = 40;

function formatRegexError(error: unknown) {
  if (!(error instanceof Error)) return "Invalid regular expression.";
  const prefix = /^Invalid regular expression: \/.*\/[a-z]*: /;
  return error.message.replace(prefix, "Invalid regular expression: ");
}

function compileSearchPattern(
  query: string,
  {
    matchCase = false,
    regex = false,
  }: { matchCase?: boolean; regex?: boolean },
): { pattern: RegExp } | { error: string } | null {
  if (!query || query.includes("\n") || query.includes("\r")) return null;
  const flags = matchCase ? "g" : "gi";
  if (!regex) {
    // An escaped literal keeps case-insensitive offsets aligned with the source.
    return {
      pattern: new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags),
    };
  }
  try {
    return { pattern: new RegExp(query, flags) };
  } catch (error) {
    return { error: formatRegexError(error) };
  }
}

function* eachLine(text: string) {
  let line = 1;
  let offset = 0;
  for (const match of text.matchAll(/\r\n|\n|\r/g)) {
    yield { line, offset, content: text.slice(offset, match.index) };
    offset = match.index + match[0].length;
    line++;
  }
  yield { line, offset, content: text.slice(offset) };
}

/**
 * Expands JavaScript regex replacement syntax (`$$`, `$&`, `` $` ``, `$'`,
 * `$1`–`$99`, `$<name>`) against one line match.
 */
function resolveReplacement(
  replacement: string,
  found: RegExpExecArray,
  line: string,
  regex: boolean,
) {
  if (!regex || !replacement.includes("$")) return replacement;
  const tokens = found.groups
    ? /\$(\$|&|`|'|\d{1,2}|<[^>]*>)/g
    : /\$(\$|&|`|'|\d{1,2})/g;
  return replacement.replace(tokens, (token: string, key: string) => {
    switch (key) {
      case "$":
        return "$";
      case "&":
        return found[0];
      case "`":
        return line.slice(0, found.index);
      case "'":
        return line.slice(found.index + found[0].length);
    }
    if (key.startsWith("<")) return found.groups?.[key.slice(1, -1)] ?? "";
    const group = Number(key);
    if (group > 0 && group < found.length) return found[group] ?? "";
    // $12 falls back to group 1 followed by "2" when group 12 is absent.
    const first = Number(key[0]);
    if (first > 0 && first < found.length)
      return (found[first] ?? "") + key.slice(1);
    return token;
  });
}

/**
 * Finds literal or regex occurrences of `query` in project text files. Matches
 * do not span lines, and `limit` caps the total so a short query stays
 * responsive. Invalid regex patterns are reported in `result.error`.
 */
export function searchProject(
  sources: Iterable<readonly [path: string, text: string]>,
  query: string,
  {
    matchCase = false,
    regex = false,
    limit = 1000,
    replacement,
  }: ProjectSearchOptions = {},
): ProjectSearchResult {
  const result: ProjectSearchResult = { files: [], total: 0, truncated: false };
  const compiled = compileSearchPattern(query, { matchCase, regex });
  if (!compiled) return result;
  if ("error" in compiled) return { ...result, error: compiled.error };
  const sorted = [...sources].sort(([a], [b]) => a.localeCompare(b));
  for (const [path, text] of sorted) {
    // Skip files without literal hits before splitting them into lines.
    if (!regex && text.search(compiled.pattern) === -1) continue;
    const matches: ProjectSearchMatch[] = [];
    for (const { line, offset, content } of eachLine(text)) {
      for (const found of content.matchAll(compiled.pattern)) {
        if (result.total === limit) {
          result.truncated = true;
          if (matches.length) result.files.push({ path, matches });
          return result;
        }
        const index = found.index;
        const match = found[0];
        const from = offset + index;
        const left = Math.max(0, index - previewContext);
        const right = index + match.length + previewContext;
        const start = index - left + (left ? 1 : 0);
        const matchEntry: ProjectSearchMatch = {
          path,
          line,
          column: index + 1,
          from,
          to: from + match.length,
          match,
          preview:
            (left ? "…" : "") +
            content.slice(left, right) +
            (right < content.length ? "…" : ""),
          start,
          end: start + match.length,
        };
        if (replacement !== undefined)
          matchEntry.replacement = resolveReplacement(
            replacement,
            found,
            content,
            regex,
          );
        matches.push(matchEntry);
        result.total++;
      }
    }
    if (matches.length) result.files.push({ path, matches });
  }
  return result;
}

/**
 * Computes all non-overlapping replacement edits for `query` in `text`.
 * Invalid regex patterns return `{ edits: [], error }` without modifying text.
 */
export function planTextReplacements(
  text: string,
  query: string,
  replacement: string,
  {
    matchCase = false,
    regex = false,
  }: { matchCase?: boolean; regex?: boolean } = {},
): { edits: ProjectSearchEdit[]; error?: string } {
  const compiled = compileSearchPattern(query, { matchCase, regex });
  if (!compiled) return { edits: [] };
  if ("error" in compiled) return { edits: [], error: compiled.error };
  const { pattern } = compiled;
  const edits: ProjectSearchEdit[] = [];
  for (const { offset, content } of eachLine(text)) {
    for (const found of content.matchAll(pattern)) {
      const from = offset + found.index;
      const to = from + found[0].length;
      edits.push({
        from,
        to,
        insert: resolveReplacement(replacement, found, content, regex),
      });
    }
  }
  return { edits };
}

/**
 * Builds a single-match edit only when the target range still holds the
 * expected matched text, preventing stale offsets from corrupting live edits.
 */
export function planSingleReplacement(
  text: string,
  match: Pick<ProjectSearchMatch, "from" | "to" | "match">,
  replacement: string,
): ProjectSearchEdit | null {
  if (match.from < 0 || match.to < match.from || match.to > text.length)
    return null;
  if (text.slice(match.from, match.to) !== match.match) return null;
  return { from: match.from, to: match.to, insert: replacement };
}

/** Applies non-overlapping UTF-16 range edits to `text`. */
export function applyTextEdits(
  text: string,
  edits: readonly ProjectSearchEdit[],
) {
  if (!edits.length) return text;
  const parts: string[] = [];
  let cursor = 0;
  for (const edit of edits.toSorted((a, b) => a.from - b.from)) {
    parts.push(text.slice(cursor, edit.from), edit.insert);
    cursor = edit.to;
  }
  parts.push(text.slice(cursor));
  return parts.join("");
}
