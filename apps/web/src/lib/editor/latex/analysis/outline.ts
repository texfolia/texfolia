import {
  maskLatexSource,
  resolveTexInclude,
  scanBalanced,
  skipSpace,
} from "@texfolia/latex-prose";
import type { OutlineItem } from "@texfolia/lint";

export type OutlineEntry = {
  path: string;
  line: number;
  title: string;
  level: number;
  children: OutlineEntry[];
};

const levels = [
  "part",
  "chapter",
  "section",
  "subsection",
  "subsubsection",
  "paragraph",
  "subparagraph",
];

/**
 * Builds the project outline tree from pre-extracted per-file outline items
 * (emitted by `texfolia_core`), avoiding any regex scanning.
 */
export function projectOutlineFromItems(
  itemsByPath: ReadonlyMap<string, readonly OutlineItem[]>,
  root: string | undefined,
): OutlineEntry[] {
  return buildOutline(itemsByPath, (path) => itemsByPath.get(path) ?? [], root);
}

function buildOutline(
  sources: { has(path: string): boolean },
  itemsAtPath: (path: string) => Iterable<OutlineItem>,
  root: string | undefined,
): OutlineEntry[] {
  const result: OutlineEntry[] = [];
  const stack: OutlineEntry[] = [];
  const visiting = new Set<string>();
  function walk(path: string) {
    if (visiting.has(path)) return;
    visiting.add(path);
    for (const item of itemsAtPath(path)) {
      if (item.kind === "include") {
        const target = resolveTexInclude(path, item.target, sources);
        if (target) walk(target);
        continue;
      }
      const entry: OutlineEntry = {
        path,
        line: item.line,
        title: item.title,
        level: item.level,
        children: [],
      };
      while (stack.length && (stack.at(-1)?.level ?? -1) >= item.level)
        stack.pop();
      (stack.at(-1)?.children ?? result).push(entry);
      stack.push(entry);
    }
    visiting.delete(path);
  }
  if (root) walk(root);
  return result;
}

export function projectOutline(
  sources: ReadonlyMap<string, string>,
  root: string | undefined,
): OutlineEntry[] {
  return buildOutline(
    sources,
    (path) => scanOutline(sources.get(path) ?? ""),
    root,
  );
}

function* scanOutline(text: string): Iterable<OutlineItem> {
  const source = maskLatexSource(text);
  // Headings come in order, so each line count continues from the last.
  let counted = 0;
  let line = 1;
  const commands =
    /\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph|input|include)\b(\*)?\s*/g;
  for (
    let match = commands.exec(source);
    match;
    match = commands.exec(source)
  ) {
    const command = match[1];
    if (!command) continue;
    let start = commands.lastIndex;
    const short = scanBalanced(source, start, "[", "]");
    if (short) start = skipSpace(source, short.end);
    const value = scanBalanced(source, start, "{", "}");
    const unbraced =
      !value && command === "input"
        ? /^[^\s%{}]+/.exec(source.slice(start))?.[0]
        : undefined;
    if (!value && !unbraced) continue;
    commands.lastIndex = value?.end ?? start + (unbraced?.length ?? 0);
    const content = value?.text ?? unbraced ?? "";
    if (command === "input" || command === "include") {
      yield { kind: "include", target: content.trim() };
      continue;
    }
    const level = levels.indexOf(command);
    for (; counted < match.index; counted++)
      if (source.charCodeAt(counted) === 10) line++;
    yield {
      kind: "section",
      line,
      title:
        (short?.text ?? content)
          .replace(/\\(?:[a-zA-Z]+)\*?\s*/g, "")
          .replace(/[{}]/g, "")
          .trim() || command,
      level,
    };
  }
}
