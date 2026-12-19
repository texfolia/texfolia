import { and, eq } from "drizzle-orm";

import type { Db } from "~/db";
import { account, user as userTable } from "~/db/schema";
import {
  gitProvider,
  gitProviders,
  hasRepositoryAccess,
} from "~/lib/git/providers";
import type { GitProvider } from "~/lib/git/schema";
import type { GitIdentity } from "~/server/git/git-action.server";

/**
 * A user's commit identity, for callers without a session. Undefined once the
 * account is gone.
 */
export async function gitIdentity(
  db: Db,
  userId: string,
): Promise<GitIdentity | undefined> {
  const [user] = await db
    .select({ id: userTable.id, name: userTable.name, email: userTable.email })
    .from(userTable)
    .where(eq(userTable.id, userId));
  return user;
}

/** Which Git platforms a user has connected with repository access. */
export async function gitAccounts({ db, userId }: { db: Db; userId: string }) {
  const accounts = await db
    .select({ provider: account.providerId, scope: account.scope })
    .from(account)
    .where(eq(account.userId, userId));
  return Object.fromEntries(
    gitProviders.map(({ id }) => [
      id,
      accounts.some(
        (a) => a.provider === id && hasRepositoryAccess(id, a.scope),
      ),
    ]),
  ) as Record<GitProvider, boolean>;
}

/**
 * The user's linked OAuth account for a platform. Throws unless it grants
 * repository access. The app exchanges it for an access token.
 */
export async function gitAccount({
  db,
  userId,
  provider,
}: {
  db: Db;
  userId: string;
  provider: GitProvider;
}) {
  const [linked] = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, provider)));
  if (!linked || !hasRepositoryAccess(provider, linked.scope))
    throw new Error(
      `Connect ${gitProvider(provider).label} repository access first.`,
    );
  return linked;
}
