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
  const result: OutlineEntry[] = [];
  const stack: OutlineEntry[] = [];
  const visiting = new Set<string>();
  function walk(path: string) {
    if (visiting.has(path)) return;
    const items = itemsByPath.get(path);
    if (!items) return;
    visiting.add(path);
    for (const item of items) {
      if (item.kind === "include") {
        const target = resolveTexInclude(path, item.target, itemsByPath);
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
  const result: OutlineEntry[] = [];
  const stack: OutlineEntry[] = [];
  const visiting = new Set<string>();
  function walk(path: string) {
    if (visiting.has(path)) return;
    const text = sources.get(path);
    if (text === undefined) return;
    visiting.add(path);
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
        const target = resolveTexInclude(path, content.trim(), sources);
        if (target) walk(target);
        continue;
      }
      const level = levels.indexOf(command);
      for (; counted < match.index; counted++)
        if (source.charCodeAt(counted) === 10) line++;
      const entry: OutlineEntry = {
        path,
        line,
        title:
          (short?.text ?? content)
            .replace(/\\(?:[a-zA-Z]+)\*?\s*/g, "")
            .replace(/[{}]/g, "")
            .trim() || command,
        level,
        children: [],
      };
      while (stack.length && (stack.at(-1)?.level ?? -1) >= level) stack.pop();
      (stack.at(-1)?.children ?? result).push(entry);
      stack.push(entry);
    }
    visiting.delete(path);
  }
  if (root) walk(root);
  return result;
}
