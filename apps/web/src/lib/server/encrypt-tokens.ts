import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { and, eq, isNotNull, or } from "drizzle-orm";

import { createDb, type Db } from "#lib/server/db/index.ts";
import { account } from "#lib/server/db/schema.ts";

/**
 * A nonce, a tag and at least one byte, in hex. Better Auth takes any hex for
 * an encrypted token, but a plain one from GitLab is 64 digits.
 */
const encrypted = /^(?:[0-9a-f]{2}){41,}$/;

/**
 * Encrypts the provider tokens that were stored before Better Auth encrypted
 * them. It can run again at any time. Throws if `secret` is not the one that
 * the encrypted tokens were made with.
 */
export async function encryptStoredTokens(db: Db, secret: string) {
  const accounts = await db
    .select({
      id: account.id,
      accessToken: account.accessToken,
      refreshToken: account.refreshToken,
    })
    .from(account)
    .where(or(isNotNull(account.accessToken), isNotNull(account.refreshToken)));

  let total = 0;
  for (const row of accounts)
    for (const name of ["accessToken", "refreshToken"] as const) {
      const token = row[name];
      if (!token) continue;
      if (encrypted.test(token)) {
        await symmetricDecrypt({ key: secret, data: token });
        continue;
      }
      // A token that was refreshed meanwhile is encrypted already.
      const { rowCount } = await db
        .update(account)
        .set({ [name]: await symmetricEncrypt({ key: secret, data: token }) })
        .where(and(eq(account.id, row.id), eq(account[name], token)));
      total += rowCount ?? 0;
    }
  return total;
}

if (import.meta.main) {
  const { DATABASE_URL, BETTER_AUTH_SECRET } = process.env;
  if (!DATABASE_URL || !BETTER_AUTH_SECRET)
    throw new Error("Set DATABASE_URL and BETTER_AUTH_SECRET.");
  const db = await createDb(DATABASE_URL);
  try {
    const total = await encryptStoredTokens(db, BETTER_AUTH_SECRET);
    console.log(`Encrypted ${total} tokens.`);
  } finally {
    await db.$client.end();
  }
}
