import { Buffer } from "node:buffer";

import type { Db } from "@texfolia/db";
import { compileKey } from "@texfolia/db/schema";
import { and, desc, eq } from "drizzle-orm";

async function digestKey(key: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return Buffer.from(hash).toString("hex");
}

export async function createCompileKey(db: Db, userId: string, label: string) {
  const key = `tf_compile_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")}`;
  await db.insert(compileKey).values({
    userId,
    digest: await digestKey(key),
    suffix: key.slice(-8),
    label,
  });
  return key;
}

export function listCompileKeys(db: Db, userId: string) {
  return db
    .select({
      id: compileKey.id,
      label: compileKey.label,
      suffix: compileKey.suffix,
      createdAt: compileKey.createdAt,
    })
    .from(compileKey)
    .where(eq(compileKey.userId, userId))
    .orderBy(desc(compileKey.createdAt));
}

export async function revokeCompileKey(db: Db, userId: string, id: string) {
  await db
    .delete(compileKey)
    .where(and(eq(compileKey.id, id), eq(compileKey.userId, userId)));
}

export async function compileKeyOwner(db: Db, authorization: string | null) {
  const key = /^bearer (tf_compile_[A-Za-z0-9_-]{43})$/i.exec(
    authorization ?? "",
  )?.[1];
  if (!key) return null;
  const [match] = await db
    .select({ userId: compileKey.userId })
    .from(compileKey)
    .where(eq(compileKey.digest, await digestKey(key)))
    .limit(1);
  return match?.userId ?? null;
}
