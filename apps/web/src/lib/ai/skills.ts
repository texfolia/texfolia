/**
 * Project-level agent conventions, read from plain project files so any
 * agent (Texfolia's or one working on a Git clone) sees the same thing:
 *
 * - `AGENTS.md` (https://agents.md) holds project instructions. A nested
 *   `AGENTS.md` applies to its folder.
 * - `.agents/skills/<name>/SKILL.md` follows the Agent Skills format
 *   (https://agentskills.io/specification): YAML frontmatter with a `name`
 *   and `description`, then Markdown instructions. Other files in the skill
 *   folder (scripts, references, assets such as LaTeX snippets) are ordinary
 *   project files.
 *
 * The browser imports these path helpers. Frontmatter parsing is in
 * `skills.server.ts`, so the `yaml` parser stays out of the browser bundle.
 */
const agentsFileName = "AGENTS.md";
const skillPath = /^\.agents\/skills\/([^/]+)\/SKILL\.md$/;

export type SkillSummary = {
  name: string;
  description: string;
  path: string;
  /** Why the file does not follow the specification, when it does not. */
  problems?: string[];
};

export function isAgentsFile(path: string) {
  return path === agentsFileName || path.endsWith(`/${agentsFileName}`);
}

/** The folder name of a skill entry point, or null for any other path. */
export function skillFolderName(path: string) {
  return skillPath.exec(path)?.[1] ?? null;
}
