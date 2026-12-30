import { createFileRoute } from "@tanstack/react-router";

import { nanosPerUsd } from "#lib/billing/pricing.ts";
import { toCsv } from "#lib/csv.ts";
import { RequestError } from "#lib/request-error.ts";
import { startOfCurrentBillingMonth } from "#lib/server/billing/ledger.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";
import { requireUser } from "#lib/server/projects/request.ts";
import { listUsageEntries } from "#lib/server/usage.ts";
import { monthKey, monthOfKey, monthPattern } from "#lib/usage-month.ts";

export const Route = createFileRoute("/api/usage/export")({
  server: {
    handlers: {
      GET: async ({ context, request }) => {
        const { id: viewerId } = requireUser(context);
        const { searchParams } = new URL(request.url);
        const organization = await resolveUserOrganization(
          context.db,
          viewerId,
          searchParams.get("organizationId"),
        );
        if (!organization) throw new RequestError(403, "Forbidden");
        const requested = searchParams.get("month");
        if (requested && !monthPattern.test(requested))
          throw new RequestError(400, "Enter a month like 2026-12.");
        const month = requested
          ? monthOfKey(requested)
          : startOfCurrentBillingMonth();

        const entries = await listUsageEntries(
          context.db,
          {
            organizationId: organization.id,
            viewerId,
            canManage:
              organization.role === "owner" || organization.role === "admin",
            month,
          },
          { limit: 50_000 },
        );
        const usd = (nanos: number) => (nanos / nanosPerUsd).toFixed(6);
        const csv = toCsv([
          [
            "Time",
            "Type",
            "Project",
            "Chat",
            "Model",
            "Person",
            "Tokens",
            "Compile seconds",
            "Cost (USD)",
            "From prepaid credit (USD)",
          ],
          ...entries.map((entry) => [
            entry.createdAt,
            entry.meter === "ai" ? "AI" : "Compile",
            entry.project.name,
            entry.chat,
            entry.model,
            entry.person,
            entry.meter === "ai" ? entry.units : null,
            entry.meter === "compile" ? entry.units : null,
            usd(entry.costNanos),
            usd(entry.prepaidNanos),
          ]),
        ]);
        return new Response(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="texfolia-usage-${monthKey(month)}.csv"`,
          },
        });
      },
    },
  },
});
