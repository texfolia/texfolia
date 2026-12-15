import type { ProjectNode } from "./paths";

/** A name beside `name` that none of `taken` uses, like `main copy.tex`. */
export function copyName(name: string, taken: Iterable<string>) {
  const used = new Set([...taken].map((entry) => entry.toLowerCase()));
  const dot = name.lastIndexOf(".");
  const [stem, extension] =
    dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let count = 1; ; count++) {
    const candidate = `${stem} copy${count > 1 ? ` ${count}` : ""}${extension}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** The `.gitignore` line for a project path, anchored at the project root. */
export function gitignoreLine(path: string, kind: ProjectNode["kind"]) {
  const anchored = `/${path.replace(/^\/+|\/+$/g, "")}`;
  return kind === "folder" ? `${anchored}/` : anchored;
}

/** `content` with `line` added, or `null` when it already has that line. */
export function appendGitignoreLine(content: string, line: string) {
  if (content.split(/\r?\n/).some((entry) => entry.trim() === line))
    return null;
  if (!content) return `${line}\n`;
  return `${content}${content.endsWith("\n") ? "" : "\n"}${line}\n`;
}

/** Whether `nodeId` is `ancestorId` or sits somewhere inside it. */
export function isWithin(
  nodes: Map<string, Pick<ProjectNode, "parentId">>,
  nodeId: string,
  ancestorId: string,
) {
  const seen = new Set<string>();
  for (
    let current: string | null | undefined = nodeId;
    current && !seen.has(current);
    current = nodes.get(current)?.parentId
  ) {
    if (current === ancestorId) return true;
    seen.add(current);
  }
  return false;
}
