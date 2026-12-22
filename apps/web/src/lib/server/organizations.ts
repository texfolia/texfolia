import { and, asc, eq, sql } from "drizzle-orm";

import type { DbConnection } from "#lib/server/db/index.ts";
import { member, organization } from "#lib/server/db/schema.ts";

export interface UserOrganization {
  id: string;
  name: string;
  slug: string;
  role: string;
  isPersonal: boolean;
  memberCount: number;
}

export function parseOrganizationMetadata(
  raw: string | null | undefined,
): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function isPersonalOrganizationMetadata(
  raw: string | null | undefined,
): boolean {
  return parseOrganizationMetadata(raw).personal === true;
}

export async function listUserOrganizations(
  db: DbConnection,
  userId: string,
): Promise<UserOrganization[]> {
  const rows = await db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      metadata: organization.metadata,
      role: member.role,
      memberCount: sql<number>`(
        SELECT count(*)::int FROM "member" m2 WHERE m2."organization_id" = ${organization.id}
      )`,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, userId))
    .orderBy(asc(organization.createdAt));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: row.role,
    isPersonal: isPersonalOrganizationMetadata(row.metadata),
    memberCount: Number(row.memberCount ?? 1),
  }));
}

/**
 * Resolves the active organization for a user (falling back to their personal
 * workspace). When `requestedOrganizationId` is
 * supplied, verifies membership and returns null if the user is not a member.
 */
export async function resolveUserOrganization(
  db: DbConnection,
  userId: string,
  requestedOrganizationId?: string | null,
): Promise<UserOrganization | null> {
  const orgs = await listUserOrganizations(db, userId);

  if (requestedOrganizationId) {
    return orgs.find((o) => o.id === requestedOrganizationId) ?? null;
  }

  return orgs.find((o) => o.isPersonal) ?? orgs[0] ?? null;
}

export async function isOrganizationAdmin(
  db: DbConnection,
  organizationId: string,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ role: member.role })
    .from(member)
    .where(
      and(eq(member.organizationId, organizationId), eq(member.userId, userId)),
    )
    .limit(1);
  return row?.role === "owner" || row?.role === "admin";
}
