import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { eq } from "drizzle-orm";

import { createDb, type Db } from "#lib/server/db/index.ts";
import * as schema from "#lib/server/db/schema.ts";
import { DATABASE_URL, runDbTests } from "#lib/server/db/testing.ts";

import { encryptStoredTokens } from "./encrypt-tokens.ts";

const { account, user } = schema;
const secret = "a-secret-that-is-only-used-in-this-test";

describe.skipIf(!runDbTests)("Stored provider tokens", () => {
  let db: Db;
  const userId = crypto.randomUUID();
  // GitLab's tokens are hex, which Better Auth takes for an encrypted token.
  const tokens = { gitlab: "0123456789abcdef".repeat(4), github: "gho_plain" };

  /** The tables that this runs on hold other tests' accounts, so undo it. */
  const rollback = new Error("rollback");
  const inTransaction = (run: (tx: Db) => Promise<void>) =>
    db
      .transaction(async (tx) => {
        await tx.delete(account);
        await tx.insert(account).values(
          Object.entries(tokens).map(([providerId, token]) => ({
            id: `${providerId}-${userId}`,
            accountId: providerId,
            providerId,
            userId,
            accessToken: token,
            refreshToken: token,
          })),
        );
        await run(tx as unknown as Db);
        throw rollback;
      })
      .catch((cause) => {
        if (cause !== rollback) throw cause;
      });

  beforeAll(async () => {
    db = await createDb(DATABASE_URL);
    await db.insert(user).values({
      id: userId,
      name: "Tokens",
      email: `${userId}@example.com`,
    });
  });
  afterAll(async () => {
    await db.delete(user).where(eq(user.id, userId));
    await db.$client.end();
  });

  test("are encrypted once, and Better Auth still reads them", async () => {
    await inTransaction(async (tx) => {
      expect(await encryptStoredTokens(tx, secret)).toBe(4);
      expect(await encryptStoredTokens(tx, secret)).toBe(0);

      const stored = JSON.stringify(await tx.select().from(account));
      for (const token of Object.values(tokens))
        expect(stored).not.toContain(token);

      const auth = betterAuth({
        secret,
        baseURL: "http://localhost",
        database: drizzleAdapter(tx, { provider: "pg", schema }),
        account: { encryptOAuthTokens: true },
        socialProviders: {
          github: { clientId: "id", clientSecret: "secret" },
          gitlab: { clientId: "id", clientSecret: "secret" },
        },
      });
      for (const [providerId, token] of Object.entries(tokens)) {
        const { accessToken } = await auth.api.getAccessToken({
          body: { accountId: `${providerId}-${userId}`, userId },
        });
        expect(accessToken).toBe(token);
      }
    });
  });

  test("are left alone when the secret is the wrong one", async () => {
    await inTransaction(async (tx) => {
      await encryptStoredTokens(tx, secret);
      const before = await tx.select().from(account);
      await expect(encryptStoredTokens(tx, "another secret")).rejects.toThrow();
      expect(await tx.select().from(account)).toEqual(before);
    });
  });
});
