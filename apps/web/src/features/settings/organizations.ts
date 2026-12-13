import { query } from "@solidjs/router";
import * as v from "valibot";

import { organizationOverview } from "#/lib/auth/organization.server";
import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";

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
