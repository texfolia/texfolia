import { error } from "@sveltejs/kit";
import { desc, eq } from "drizzle-orm";

import { creditEntry } from "#lib/server/db/schema.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals, url }) => {
  if (!locals.user) throw error(401, "Unauthorized");

  const org = await resolveUserOrganization(
    locals.db,
    locals.user.id,
    url.searchParams.get("organizationId"),
  );
  if (!org) throw error(403, "Forbidden");

  const rows = await locals.db
    .select()
    .from(creditEntry)
    .where(eq(creditEntry.accountId, org.id))
    .orderBy(desc(creditEntry.createdAt))
    .limit(500);

  const header = "id,created_at,kind,meter,state,amount_nanos,units";
  const lines = rows.map(
    (r) =>
      `${r.id},${r.createdAt.toISOString()},${r.kind},${r.meter ?? ""},${r.state},${r.amountNanos.toString()},${r.units?.toString() ?? ""}`,
  );

  return new Response([header, ...lines].join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="texfolia-usage.csv"',
    },
  });
};
