import { command, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";

import { projectWorkspace } from "#lib/projects/workspace.remote.ts";
import { requireProject } from "#lib/server/projects/request.ts";
import {
  applyReviewOperation,
  listProjectReviews,
  reviewOperationSchema,
} from "#lib/server/projects/reviews.ts";

export const projectReviews = query(
  v.pipe(v.string(), v.uuid()),
  async (projectId) => {
    const { locals } = await requireProject(projectId);
    return listProjectReviews(locals.db, projectId);
  },
);

export const updateReview = command(
  reviewOperationSchema,
  async (operation) => {
    const { projectId } = operation;
    const { locals, access } = await requireProject(projectId);
    const result = await applyReviewOperation(
      locals,
      access,
      { id: locals.user?.id ?? null, name: locals.user?.name ?? "Guest" },
      operation,
      true,
    );
    if (!result.ok) error(result.status, result.error);
    await projectReviews(projectId).refresh();
    if (result.action === "accept") await projectWorkspace(projectId).refresh();
  },
);
