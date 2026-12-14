import { eq } from "drizzle-orm";

import type { Db } from "~/db";
import { account } from "~/db/schema";

export function listConnections(db: Db, userId: string) {
  return db
    .select({
      id: account.id,
      provider: account.providerId,
      scope: account.scope,
      createdAt: account.createdAt,
    })
    .from(account)
    .where(eq(account.userId, userId))
    .orderBy(account.createdAt);
}
