import { error, json } from "@sveltejs/kit";
import * as v from "valibot";

import { gitOperationFields, runGitOperation } from "#lib/server/git.ts";
import {
  canManage,
  canWrite,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";

import type { RequestHandler } from "./$types";

const gitActionSchema = v.object(gitOperationFields);

export const GET: RequestHandler = async ({ params, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  try {
    return json(
      await runGitOperation(locals.db, locals.sources, {
        projectId: params.projectId,
        action: "status",
      }),
    );
  } catch (err) {
    throw error(
      409,
      err instanceof Error ? err.message : "Git status unavailable",
    );
  }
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
  if (!access) throw error(404, "Project not found");

  const rawBody = await request.json().catch(() => null);
  const parsed = v.safeParse(gitActionSchema, rawBody);
  if (!parsed.success) {
    throw error(400, parsed.issues[0]?.message ?? "Invalid Git action");
  }

  const { action } = parsed.output;
  if (action !== "diff" && !canWrite(access.role))
    throw error(403, "Write access required");
  if ((action === "link" || action === "unlink") && !canManage(access.role)) {
    throw error(403, "Manage access required");
  }

  try {
    const result = await runGitOperation(locals.db, locals.sources, {
      ...parsed.output,
      projectId: params.projectId,
      userId: locals.user?.id,
      bindings: locals.bindings,
      authorName: locals.user?.name ?? "User",
      authorEmail: locals.user?.email ?? "user@texfolia.com",
    });
    return json(result);
  } catch (err) {
    throw error(
      400,
      err instanceof Error ? err.message : "Git operation failed",
    );
  }
};
