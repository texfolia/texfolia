import { command, getRequestEvent, query, requested } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import { resolveProjectAccess } from "#lib/server/projects/access.ts";
import {
  applyReviewOperation,
  listProjectReviews,
  reviewOperationSchema,
} from "#lib/server/projects/reviews.ts";

export const projectReviews = query(
  v.pipe(v.string(), v.uuid()),
  async (projectId) => {
    const { locals, cookies } = getRequestEvent();
    const access = await resolveProjectAccess(
      locals.db,
      projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) error(404, "Project not found");
    return listProjectReviews(locals.db, projectId);
  },
);

export const updateReview = command(
  reviewOperationSchema,
  async (operation) => {
    const { locals, cookies } = getRequestEvent();
    const access = await resolveProjectAccess(
      locals.db,
      operation.projectId,
      locals.user?.id ?? null,
      cookies.get("texfolia_share"),
    );
    if (!access) error(404, "Project not found");
    const result = await applyReviewOperation(
      locals,
      access,
      { id: locals.user?.id ?? null, name: locals.user?.name ?? "Guest" },
      operation,
      true,
    );
    if (result.ok) {
      for (const { arg, query, ignore } of requested(projectReviews, 1)) {
        if (arg === operation.projectId) void query.refresh();
        else ignore();
      }
    } else {
      await requested(projectReviews, 1).ignoreAll();
    }
    return result;
  },
);
