import { getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import { listCompileJobs } from "#lib/server/compile.ts";
import {
  canComment,
  canManage,
  canWrite,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";
import { loadProjectConfig } from "#lib/server/projects/config.ts";
import { listProjectNodes } from "#lib/server/projects/tree.ts";

export const projectWorkspace = query(
  v.pipe(v.string(), v.uuid()),
  async (id) => {
    const { locals, cookies } = getRequestEvent();
    const access = await resolveProjectAccess(
      locals.db,
      id,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) error(404, "Project not found");

    const [nodes, builds] = await Promise.all([
      listProjectNodes(locals.db, id),
      listCompileJobs(locals.db, id, 10),
    ]);
    const config = await loadProjectConfig(locals.db, locals.s3, id, nodes);
    return {
      projectName: access.project.name,
      engine: config.engine,
      mainFile: config.mainFile,
      gitBranch: access.project.gitBranch,
      canWrite: canWrite(access.role),
      canReview: canComment(access.role),
      canManage: canManage(access.role),
      nodes,
      builds,
    };
  },
);
