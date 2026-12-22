import { error, fail } from "@sveltejs/kit";
import { desc, eq, sql } from "drizzle-orm";
import * as v from "valibot";

import {
  getMeterSettings,
  lockOrganizationWallet,
  meterSettingsSchema,
} from "#lib/server/billing/ledger.ts";
import { storageNanosPerGbMonth } from "#lib/server/billing/pricing.ts";
import { creditEntry, organization } from "#lib/server/db/schema.ts";
import {
  isOrganizationAdmin,
  listUserOrganizations,
  resolveUserOrganization,
} from "#lib/server/organizations.ts";
import { formatUsdFromNanos } from "#lib/usage-summary.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.user) error(401, "Unauthorized");
  const orgs = await listUserOrganizations(locals.db, locals.user.id);
  const requested = url.searchParams.get("organizationId");
  const org = requested
    ? orgs.find(({ id }) => id === requested)
    : (orgs.find(({ isPersonal }) => isPersonal) ?? orgs[0]);
  if (requested && !org) error(404, "Organization not found");

  const [rows, caps] = org
    ? await Promise.all([
        locals.db
          .select()
          .from(creditEntry)
          .where(eq(creditEntry.accountId, org.id))
          .orderBy(desc(creditEntry.createdAt))
          .limit(50),
        getMeterSettings(locals.db, org.id),
      ])
    : ([[], {}] as const);

  return {
    storageRate: formatUsdFromNanos(Number(storageNanosPerGbMonth)),
    organizationId: org?.id ?? null,
    organizations: orgs.map(({ id, name }) => ({ id, name })),
    canManage: org?.role === "owner" || org?.role === "admin",
    aiUsd: caps.aiNanos == null ? "" : (caps.aiNanos / 1e9).toFixed(2),
    compileSeconds: caps.compileSeconds ?? undefined,
    storageBytes: caps.storageBytes ?? undefined,
    entries: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      meter: r.meter,
      state: r.state,
      amountUsd: (
        Number(
          r.meter === "ai" && r.quotedNanos !== null
            ? -r.quotedNanos
            : r.amountNanos,
        ) / 1e9
      ).toFixed(4),
      createdAt: r.createdAt.toISOString(),
    })),
  };
};

export const actions: Actions = {
  saveCap: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const org = await resolveUserOrganization(
      locals.db,
      locals.user.id,
      String(form.get("organizationId") ?? ""),
    );
    if (
      !org ||
      !(await isOrganizationAdmin(locals.db, org.id, locals.user.id))
    ) {
      return fail(403, {
        error: "Organization owner or admin access required.",
      });
    }
    const ai = String(form.get("aiUsd") ?? "").trim();
    const compile = String(form.get("compileSeconds") ?? "").trim();
    const storage = String(form.get("storageBytes") ?? "").trim();
    const aiUsd = Number(ai);
    if (ai && (!Number.isFinite(aiUsd) || aiUsd < 0 || aiUsd > 10_000)) {
      return fail(400, { error: "Enter an AI limit from $0 to $10,000." });
    }
    const parsed = v.safeParse(meterSettingsSchema, {
      aiNanos: ai ? Math.round(aiUsd * 100) * 10_000_000 : null,
      compileSeconds: compile ? Number(compile) : null,
      storageBytes: storage ? Number(storage) : null,
    });
    if (!parsed.success)
      return fail(400, {
        error:
          "Enter nonnegative whole numbers for compile seconds and storage bytes.",
      });

    await locals.db.transaction(async (tx) => {
      await lockOrganizationWallet(tx, org.id);
      await tx
        .update(organization)
        .set({
          settings: sql`coalesce(${organization.settings}, '{}'::jsonb) || ${JSON.stringify(parsed.output)}::jsonb`,
        })
        .where(eq(organization.id, org.id));
    });
    return { saved: true };
  },
};
