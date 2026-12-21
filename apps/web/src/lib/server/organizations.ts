import { and, asc, eq, sql } from "drizzle-orm";

import type { Db } from "#lib/server/db/index.ts";
import { member, organization, user } from "#lib/server/db/schema.ts";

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

function personalSlugForUser(userId: string): string {
  const clean = userId
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 20);
  return `personal-${clean || crypto.randomUUID().slice(0, 12)}`;
}

/**
 * Provisions a one-member personal organization for a newly created user.
 * Idempotent: returns the existing personal organization if one already exists.
 */
export async function ensurePersonalOrganization(
  db: Db,
  u: { id: string; name?: string | null; email?: string | null },
): Promise<{ id: string; name: string; slug: string }> {
  const existing = await db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      metadata: organization.metadata,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(and(eq(member.userId, u.id), eq(member.role, "owner")))
    .orderBy(asc(organization.createdAt));

  const personal = existing.find((row) =>
    isPersonalOrganizationMetadata(row.metadata),
  );
  if (personal) {
    return { id: personal.id, name: personal.name, slug: personal.slug };
  }

  const orgId = crypto.randomUUID();
  const baseName = u.name?.trim() || u.email?.split("@")[0] || "Personal";
  const name = `${baseName}'s Workspace`;
  const slug = personalSlugForUser(u.id);
  const now = new Date();

  await db
    .insert(organization)
    .values({
      id: orgId,
      name,
      slug,
      metadata: JSON.stringify({ personal: true, ownerUserId: u.id }),
      createdAt: now,
    })
    .onConflictDoNothing();

  const [created] = await db
    .select({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
    })
    .from(organization)
    .where(eq(organization.slug, slug))
    .limit(1);

  const resolved = created ?? { id: orgId, name, slug };

  await db
    .insert(member)
    .values({
      id: crypto.randomUUID(),
      organizationId: resolved.id,
      userId: u.id,
      role: "owner",
      createdAt: now,
    })
    .onConflictDoNothing();

  return resolved;
}

export async function listUserOrganizations(
  db: Db,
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
 * workspace, creating one if missing). When `requestedOrganizationId` is
 * supplied, verifies membership and returns null if the user is not a member.
 */
export async function resolveUserOrganization(
  db: Db,
  userId: string,
  requestedOrganizationId?: string | null,
): Promise<UserOrganization | null> {
  let orgs = await listUserOrganizations(db, userId);

  if (requestedOrganizationId) {
    return orgs.find((o) => o.id === requestedOrganizationId) ?? null;
  }

  if (orgs.length === 0) {
    const [u] = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (!u) return null;
    await ensurePersonalOrganization(db, u);
    orgs = await listUserOrganizations(db, userId);
  }

  return orgs.find((o) => o.isPersonal) ?? orgs[0] ?? null;
}

export async function isOrganizationAdmin(
  db: Db,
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
