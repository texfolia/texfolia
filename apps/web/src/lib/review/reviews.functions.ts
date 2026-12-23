import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import { requireProject } from "#lib/server/projects/request.ts";
import {
  applyReviewOperation,
  listProjectReviews,
  reviewOperationSchema,
} from "#lib/server/projects/reviews.ts";

const getProjectReviews = createServerFn()
  .validator(v.pipe(v.string(), v.uuid()))
  .handler(async ({ context, data: projectId }) => {
    await requireProject(context, projectId);
    return listProjectReviews(context.db, projectId);
  });

export type ProjectReviews = Awaited<ReturnType<typeof getProjectReviews>>;

export const projectReviewsQuery = (projectId: string) =>
  queryOptions({
    queryKey: ["project", projectId, "reviews"],
    queryFn: ({ signal }) => getProjectReviews({ data: projectId, signal }),
    // The project's room reports every change.
    staleTime: Infinity,
  });

export const updateReview = createServerFn({ method: "POST" })
  .validator(reviewOperationSchema)
  .handler(async ({ context, data: operation }) => {
    const access = await requireProject(context, operation.projectId);
    const result = await applyReviewOperation(
      context,
      access,
      { id: context.user?.id ?? null, name: context.user?.name ?? "Guest" },
      operation,
    );
    if (!result.ok) throw new RequestError(result.status, result.error);
    return result;
  });
