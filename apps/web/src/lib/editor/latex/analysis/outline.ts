import type { OutlineItem } from "@texfolia/lint";

export type OutlineEntry = {
  path: string;
  line: number;
  title: string;
  level: number;
  children: OutlineEntry[];
};

/**
 * Finds an include's file from the project's root or the including file's
 * folder, with or without `.tex`.
 */
function resolveInclude(
  from: string,
  target: string,
  files: ReadonlyMap<string, unknown>,
): string | undefined {
  const folder = from.split("/").slice(0, -1).join("/");
  for (const candidate of [target, `${folder}/${target}`]) {
    const parts: string[] = [];
    for (const part of candidate.split("/")) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    const path = parts.join("/");
    if (files.has(path)) return path;
    if (files.has(`${path}.tex`)) return `${path}.tex`;
  }
  return undefined;
}

/** The project's headings as a tree, following includes from `root`. */
export function projectOutline(
  files: ReadonlyMap<string, { outline: readonly OutlineItem[] }>,
  root: string | undefined,
): OutlineEntry[] {
  const result: OutlineEntry[] = [];
  const stack: OutlineEntry[] = [];
  const visiting = new Set<string>();
  function walk(path: string) {
    if (visiting.has(path)) return;
    visiting.add(path);
    for (const item of files.get(path)?.outline ?? []) {
      if (item.kind === "include") {
        const target = resolveInclude(path, item.target, files);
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

/** The headings around a line of a file, from the outermost in. */
export function headingsAt(
  outline: readonly OutlineEntry[],
  path: string,
  line: number,
): OutlineEntry[] {
  let found: OutlineEntry[] = [];
  const visit = (entries: readonly OutlineEntry[], above: OutlineEntry[]) => {
    for (const entry of entries) {
      const trail = entry.path === path ? [...above, entry] : above;
      if (entry.path === path && entry.line <= line) found = trail;
      visit(entry.children, trail);
    }
  };
  visit(outline, []);
  return found;
}
