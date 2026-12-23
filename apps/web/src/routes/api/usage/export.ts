import { createFileRoute } from "@tanstack/react-router";
import { desc, eq } from "drizzle-orm";

import { RequestError } from "#lib/request-error.ts";
import { creditEntry } from "#lib/server/db/schema.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";
import { requireUser } from "#lib/server/projects/request.ts";

export const Route = createFileRoute("/api/usage/export")({
  server: {
    handlers: {
      GET: async ({ context, request }) => {
        const { id: userId } = requireUser(context);
        const org = await resolveUserOrganization(
          context.db,
          userId,
          new URL(request.url).searchParams.get("organizationId"),
        );
        if (!org) throw new RequestError(403, "Forbidden");

        const rows = await context.db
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
      },
    },
  },
});
