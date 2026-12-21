import { error, json } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import { account } from "#lib/server/db/schema.ts";
import { runGitOperation } from "#lib/server/git.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

const gitActionSchema = v.object({
  action: v.picklist([
    "commit",
    "createBranch",
    "switchBranch",
    "pull",
    "push",
  ]),
  message: v.optional(v.string()),
  branch: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1))),
});

async function findGitToken(
  db: App.Locals["db"],
  userId: string | undefined,
  remoteUrl: string | null,
): Promise<string | undefined> {
  if (!userId || !remoteUrl) return undefined;
  const accounts = await db
    .select({
      providerId: account.providerId,
      accessToken: account.accessToken,
    })
    .from(account)
    .where(eq(account.userId, userId));
  const matched = accounts.find(
    (a) =>
      (remoteUrl.includes("github.com") && a.providerId === "github") ||
      (remoteUrl.includes("gitlab.com") && a.providerId === "gitlab"),
  );
  return matched?.accessToken ?? undefined;
}

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const status = await runGitOperation(locals.db, locals.sources, {
    projectId: params.projectId,
    action: "status",
    remoteUrl: access.project.gitUrl,
    defaultBranch: access.project.gitBranch,
  });

  return json({
    gitUrl: access.project.gitUrl,
    ...status,
  });
};

export const POST: RequestHandler = async ({
  params,
  request,
  locals,
  cookies,
}) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access || !canWrite(access.role)) {
    throw error(403, "Write access required");
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = v.safeParse(gitActionSchema, rawBody);
  if (!parsed.success) {
    throw error(400, parsed.issues[0]?.message ?? "Invalid Git action");
  }

  const authToken = await findGitToken(
    locals.db,
    locals.user?.id,
    access.project.gitUrl,
  );

  try {
    const result = await runGitOperation(locals.db, locals.sources, {
      projectId: params.projectId,
      action: parsed.output.action,
      remoteUrl: access.project.gitUrl,
      defaultBranch: access.project.gitBranch,
      branch: parsed.output.branch,
      message: parsed.output.message,
      authorName: locals.user?.name ?? "User",
      authorEmail: locals.user?.email ?? "user@texfolia.com",
      authToken,
    });
    return json(result);
  } catch (err) {
    throw error(
      400,
      err instanceof Error ? err.message : "Git operation failed",
    );
  }
};
