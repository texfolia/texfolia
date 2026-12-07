import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { ensureSession } from "#/features/auth/auth.functions";

import { organizationAuditCategories } from "./audit";

const getOrganizationAuditLogSchema = v.object({
  organizationId: v.pipe(v.string(), v.minLength(1)),
  category: v.optional(v.picklist(organizationAuditCategories)),
  limit: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100)),
  ),
  cursor: v.optional(
    v.object({
      createdAt: v.pipe(v.string(), v.minLength(1)),
      id: v.pipe(v.string(), v.uuid()),
    }),
  ),
});

/**
 * Read-only server function for the organization audit log.
 * Access control (owner/admin only) is enforced in `listOrganizationAuditEvents`.
 */
export const getOrganizationAuditLog = createServerFn({ method: "GET" })
  .validator(getOrganizationAuditLogSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const { listOrganizationAuditEvents } = await import("./audit.server");
    return listOrganizationAuditEvents(context.db, {
      userId: session.user.id,
      organizationId: data.organizationId,
      category: data.category,
      limit: data.limit,
      cursor: data.cursor,
    });
  });
