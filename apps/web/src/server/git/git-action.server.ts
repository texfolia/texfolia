import * as v from "valibot";

import {
  type GitAction,
  gitActionSchema,
  type GitResult,
} from "../../lib/git/schema";

/** Who a Git action runs as; commits carry the name and email. */
export type GitIdentity = { id: string; name: string; email: string };

/**
 * Runs a Git action on a project: the one path for the app, the agent
 * and MCP. The project's collaboration room saves open documents first and
 * checks the user's role: viewer for status and diff, editor for the rest.
 */
export async function runGitAction({
  collaboration,
  projectId,
  user,
  action,
}: {
  collaboration: Env["COLLABORATION"];
  projectId: string;
  user: GitIdentity;
  action: GitAction;
}): Promise<GitResult> {
  const result = await collaboration.getByName(projectId).gitAction({
    projectId,
    user: { id: user.id, name: user.name, email: user.email },
    // JSON Schema cannot carry trimming or ref-name rules, so tools' input
    // is checked again here.
    action: v.parse(
      gitActionSchema,
      action.kind === "link" || action.kind === "import"
        ? { ...action, remote: action.remote.url }
        : action,
    ),
  });
  return { status: result.status, diff: result.diff };
}
