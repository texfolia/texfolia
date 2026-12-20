import { desc, eq } from "drizzle-orm";

import { creditEntry } from "#lib/server/db/schema.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  const rows = await locals.db
    .select()
    .from(creditEntry)
    .where(eq(creditEntry.accountId, locals.user!.id))
    .orderBy(desc(creditEntry.createdAt))
    .limit(50);

  return {
    entries: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      meter: r.meter,
      state: r.state,
      amountUsd: (Number(r.amountNanos) / 1e9).toFixed(4),
      createdAt: r.createdAt.toISOString(),
    })),
  };
};
