import { and, desc, eq } from "drizzle-orm";

import type { Db } from "~/db";
import { apikey } from "~/db/schema";
import type { Auth } from "~/lib/auth/auth";
import { compileKeyPrefix } from "~/lib/compile/keys";

// Better Auth's API-key plugin owns the keys: it generates and hashes them,
// and verifies them. Listing and revoking read its table directly.

export async function createCompileKey(
  auth: Auth,
  userId: string,
  label: string,
) {
  const created = await auth.api.createApiKey({
    body: { name: label, userId },
  });
  return created.key;
}

export async function listCompileKeys(db: Db, userId: string) {
  const keys = await db
    .select({
      id: apikey.id,
      label: apikey.name,
      start: apikey.start,
      createdAt: apikey.createdAt,
    })
    .from(apikey)
    .where(eq(apikey.referenceId, userId))
    .orderBy(desc(apikey.createdAt));
  // Keys are created with a name; the plugin's column allows none.
  return keys.map((key) => ({ ...key, label: key.label ?? "" }));
}

export async function revokeCompileKey(db: Db, userId: string, id: string) {
  await db
    .delete(apikey)
    .where(and(eq(apikey.id, id), eq(apikey.referenceId, userId)));
}

const bearer = new RegExp(`^bearer (${compileKeyPrefix}[A-Za-z0-9_-]+)$`, "i");

/** The user a compile key belongs to, or null for a missing or invalid key. */
export async function compileKeyOwner(
  auth: Auth,
  authorization: string | null,
) {
  const key = bearer.exec(authorization ?? "")?.[1];
  if (!key) return null;
  const result = await auth.api.verifyApiKey({ body: { key } });
  return result.valid ? (result.key?.referenceId ?? null) : null;
}
