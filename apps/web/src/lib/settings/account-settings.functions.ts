import { createServerFn } from "@tanstack/react-start";
import { account } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import { ensureSession } from "#/features/auth/auth.functions";
import { dollarCapSchema } from "#/lib/ai/schema";

export const getConnections = createServerFn({ method: "GET" }).handler(
  async ({ context }) => {
    const session = await ensureSession();
    return context.db
      .select({
        id: account.id,
        provider: account.providerId,
        scope: account.scope,
        createdAt: account.createdAt,
      })
      .from(account)
      .where(eq(account.userId, session.user.id))
      .orderBy(account.createdAt);
  },
);
export const getAccountAiSettings = createServerFn({ method: "GET" }).handler(
  async ({ context }) => {
    const session = await ensureSession();
    const server = await import("./account-settings.server");
    return server.getAccountAiSettings(context.db, session.user.id);
  },
);
export const saveAccountAiSettings = createServerFn({ method: "POST" })
  .validator(
    v.variant("kind", [
      v.object({
        kind: v.literal("model"),
        model: v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(200))),
      }),
      v.object({
        kind: v.literal("cap"),
        dollars: dollarCapSchema,
      }),
    ]),
  )
  .handler(async ({ context, data }) => {
    const session = await ensureSession();
    const server = await import("./account-settings.server");
    return server.saveAccountAiSettings(context.db, session.user.id, data);
  });
