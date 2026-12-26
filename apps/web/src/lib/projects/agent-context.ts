import type { SourceSelectionRange } from "#lib/editor/source-annotations.ts";

/** Part of a file that a message to the agent is about. */
export interface AgentContext {
  path: string;
  startLine: number;
  endLine: number;
  text: string;
  /** What the editor reported there. */
  problem?: { severity: string; message: string; source?: string };
}

/** More than this the agent reads from the file itself. */
const maxQuoted = 4000;

export function contextAt(
  path: string,
  { source, from, to }: SourceSelectionRange,
  problem?: AgentContext["problem"],
): AgentContext {
  const startLine = source.slice(0, from).split("\n").length;
  const text = source.slice(from, to);
  return {
    path,
    startLine,
    endLine: startLine + text.trimEnd().split("\n").length - 1,
    text,
    problem,
  };
}

export function contextLabel({ path, startLine, endLine }: AgentContext) {
  return startLine === endLine
    ? `${path}:${startLine}`
    : `${path}:${startLine}–${endLine}`;
}

/** What is sent: the message, then what it is about. */
export function messageWithContext(
  message: string,
  context: readonly AgentContext[],
) {
  const blocks = context.map((item) => {
    const { path, startLine, endLine, text, problem } = item;
    const lines =
      startLine === endLine
        ? `line ${startLine}`
        : `lines ${startLine}–${endLine}`;
    const intro = `In ${mention(path)}, ${lines}`;
    const reported =
      problem &&
      `${problem.severity}${problem.source ? ` (${problem.source})` : ""}: ${problem.message}`;
    const quoted =
      text.trim() && text.length <= maxQuoted ? `\n${fencedBlock(text)}` : "";
    return `${intro}${reported ? `, the editor reports this ${reported}` : ""}${quoted ? ":" : "."}${quoted}`;
  });
  const asked =
    message.trim() ||
    (context.some(({ problem }) => problem) ? "Fix this." : "");
  return [asked, ...blocks].filter(Boolean).join("\n\n");
}

/** Quotes source in a fence that nothing inside it can close. */
function fencedBlock(text: string) {
  const longest = Math.max(
    2,
    ...(text.match(/`+/g) ?? []).map(({ length }) => length),
  );
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text.replace(/\n$/, "")}\n${fence}`;
}

/** How a message names a file. */
export const mention = (path: string) =>
  /\s/.test(path) ? `@"${path}"` : `@${path}`;

/** The names of the skills among a project's files. */
export function skillNames(paths: readonly string[]) {
  return paths.flatMap(
    (path) => /^\.agents\/skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1] ?? [],
  );
}
