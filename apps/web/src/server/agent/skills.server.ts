import { parse } from "yaml";

import { skillFolderName, type SkillSummary } from "../../lib/agent/skills";

/** Frontmatter limits from the Agent Skills specification. */
const maxNameLength = 64;
const maxDescriptionLength = 1024;
const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Splits a leading `---` YAML block from the Markdown body. */
function frontmatter(source: string) {
  if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  return match?.[1];
}

/**
 * Reads a SKILL.md's name and description. Problems are reported rather than
 * thrown, so one malformed skill does not hide the others.
 */
export function parseSkill(path: string, source: string): SkillSummary {
  const folder = skillFolderName(path) ?? "";
  const problems: string[] = [];
  const block = frontmatter(source);
  let data: unknown;
  if (block === undefined) problems.push("Missing YAML frontmatter.");
  else
    try {
      data = parse(block);
    } catch {
      problems.push("Frontmatter is not valid YAML.");
    }
  const fields =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  if (block !== undefined && data !== undefined && fields !== data)
    problems.push("Frontmatter must be a YAML mapping.");

  let name = folder;
  if (typeof fields.name === "string" && fields.name.trim()) {
    name = fields.name.trim();
    if (name.length > maxNameLength || !namePattern.test(name))
      problems.push(
        "name must be 1–64 lowercase letters, digits, and single hyphens.",
      );
    // The name goes to the model, so a broken one must not be long either.
    name = name.slice(0, maxNameLength);
    if (name !== folder)
      problems.push(`name must match its folder name (${folder}).`);
  } else problems.push("Missing name.");

  let description = "";
  if (typeof fields.description === "string" && fields.description.trim()) {
    description = fields.description.trim();
    if (description.length > maxDescriptionLength) {
      problems.push("description must be at most 1024 characters.");
      description = `${description.slice(0, maxDescriptionLength)}…`;
    }
  } else problems.push("Missing description.");

  return {
    name,
    description,
    path,
    ...(problems.length ? { problems } : {}),
  };
}
