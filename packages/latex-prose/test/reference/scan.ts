export function skipSpace(source: string, index: number): number {
  while (index < source.length && /\s/.test(source[index] ?? "")) index++;
  return index;
}

export function scanBalanced(
  source: string,
  start: number,
  open = "{",
  close = "}",
  unclosedToEnd = false,
): { text: string; end: number } | undefined {
  if (source[start] !== open) return undefined;
  let depth = 1;
  for (let index = start + 1; index < source.length; index++) {
    if (source[index] === "\\") {
      index++;
      continue;
    }
    if (source[index] === open) depth++;
    else if (source[index] === close && --depth === 0)
      return { text: source.slice(start + 1, index), end: index + 1 };
  }
  return unclosedToEnd
    ? { text: source.slice(start + 1), end: source.length }
    : undefined;
}

export function resolveTexInclude(
  from: string,
  target: string,
  files: { has(path: string): boolean },
): string | undefined {
  const normalize = (path: string) => {
    const parts: string[] = [];
    for (const part of path.split("/")) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    return parts.join("/");
  };
  const directory = from.split("/").slice(0, -1).join("/");
  for (const candidate of [target, `${directory}/${target}`]) {
    const path = normalize(candidate);
    if (files.has(path)) return path;
    if (files.has(`${path}.tex`)) return `${path}.tex`;
  }
  return undefined;
}
