import { query } from "@solidjs/router";
import * as v from "valibot";

import { organizationOverview } from "~/data/auth/organization.server";
import { requireSession } from "~/lib/auth/session";

export async function readOrganizations(input: string | null) {
  "use server";
  const organizationId =
    v.parse(v.nullable(v.pipe(v.string(), v.minLength(1))), input) ?? undefined;
  const search = organizationId
    ? `?${new URLSearchParams({ organizationId })}`
    : "";
  const { db, userId } = await requireSession(
    `/settings/organizations${search}`,
  );
  return organizationOverview(db, { userId, organizationId });
}

export const loadOrganizations = query(readOrganizations, "organizations");
export type Organization = NonNullable<
  Awaited<ReturnType<typeof readOrganizations>>["selected"]
>;
