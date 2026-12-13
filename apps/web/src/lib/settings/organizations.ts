import { query } from "@solidjs/router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { organizationAuditCategories } from "#/lib/audit/audit";
import { listOrganizationAuditEvents } from "#/lib/audit/audit.server";
import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";
import { organizationOverview } from "#/lib/organizations/organization.server";
import {
  templateDraftSchema,
  templateVisibilitySchema,
  type TemplateDraft,
  type TemplateVisibility,
} from "#/lib/templates/hosted";
import {
  changeTemplateVisibility,
  saveTemplateDraft,
} from "#/lib/templates/hosted.server";

async function organizationSession(id?: string) {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) {
    const search = id ? `?${new URLSearchParams({ organizationId: id })}` : "";
    throw loginRedirect(`/settings/organizations${search}`);
  }
  return { db: event.locals.web.db, userId: session.user.id };
}

export async function readOrganizations(input: string | null) {
  "use server";
  const organizationId =
    v.parse(v.nullable(v.pipe(v.string(), v.minLength(1))), input) ?? undefined;
  const { db, userId } = await organizationSession(organizationId);
  return organizationOverview(db, { userId, organizationId });
}

export const loadOrganizations = query(readOrganizations, "organizations");
export type Organization = NonNullable<
  Awaited<ReturnType<typeof readOrganizations>>["selected"]
>;

const auditInput = v.object({
  organizationId: v.pipe(v.string(), v.minLength(1)),
  category: v.optional(v.picklist(organizationAuditCategories)),
  cursor: v.optional(
    v.object({
      createdAt: v.pipe(v.string(), v.minLength(1)),
      id: v.pipe(v.string(), v.uuid()),
    }),
  ),
});

export async function readOrganizationAudit(
  input: v.InferInput<typeof auditInput>,
) {
  "use server";
  const data = v.parse(auditInput, input);
  const { db, userId } = await organizationSession(data.organizationId);
  return listOrganizationAuditEvents(db, { ...data, userId });
}

export async function createOrganizationTemplate(input: TemplateDraft) {
  "use server";
  const data = v.parse(templateDraftSchema, input);
  const { db, userId } = await organizationSession(data.organizationId);
  await saveTemplateDraft({ db, userId, bucket: env.SOURCES, data });
}

export async function setOrganizationTemplateVisibility(
  input: TemplateVisibility,
) {
  "use server";
  const data = v.parse(templateVisibilitySchema, input);
  const { db, userId } = await organizationSession(data.organizationId);
  await changeTemplateVisibility(db, userId, data);
}
