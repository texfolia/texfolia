import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import * as v from "valibot";

import { ensureSession } from "#/features/auth/auth.functions";

export const getOrganizations = createServerFn({ method: "GET" })
  .validator(
    v.object({
      organizationId: v.optional(v.pipe(v.string(), v.minLength(1))),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { organizationOverview } = await import("./organization.server");
    return organizationOverview(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
    });
  });

export const getOrganizationInvitation = createServerFn({ method: "GET" })
  .validator(v.object({ invitationId: v.pipe(v.string(), v.minLength(1)) }))
  .handler(({ data, context }) =>
    context.auth.api.getInvitation({
      query: { id: data.invitationId },
      headers: getRequestHeaders(),
    }),
  );
