import type { Db } from "@texfolia/db";
import { user as userTable } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import { type GitAction, gitActionSchema, type GitResult } from "./schema";

/** Who a Git action runs as; commits carry the name and email. */
export type GitIdentity = { id: string; name: string; email: string };

/**
 * A user's commit identity, for callers without a session. Undefined once the
 * account is gone.
 */
export async function gitIdentity(
  db: Db,
  userId: string,
): Promise<GitIdentity | undefined> {
  const [user] = await db
    .select({ id: userTable.id, name: userTable.name, email: userTable.email })
    .from(userTable)
    .where(eq(userTable.id, userId));
  return user;
}

/**
 * Runs a Git action on a project: the one path for the app, the assistant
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
    action: v.parse(gitActionSchema, action),
  });
  return { status: result.status, diff: result.diff };
}
