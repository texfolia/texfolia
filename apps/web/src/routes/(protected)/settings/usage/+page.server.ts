import { fail } from "@sveltejs/kit";
import { desc, eq } from "drizzle-orm";

import { creditEntry, user } from "#lib/server/db/schema.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";

import type { Actions, PageServerLoad } from "./$types";

function readSettingsRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

export const load: PageServerLoad = async ({ locals, url }) => {
  const org = await resolveUserOrganization(
    locals.db,
    locals.user!.id,
    url.searchParams.get("organizationId"),
  );

  const [rows, [userRow]] = await Promise.all([
    org
      ? locals.db
          .select()
          .from(creditEntry)
          .where(eq(creditEntry.accountId, org.id))
          .orderBy(desc(creditEntry.createdAt))
          .limit(50)
      : Promise.resolve([]),
    locals.db
      .select({ settings: user.settings })
      .from(user)
      .where(eq(user.id, locals.user!.id))
      .limit(1),
  ]);

  const settings = readSettingsRecord(userRow?.settings);
  const capNanos =
    typeof settings.aiCapNanos === "number" ? settings.aiCapNanos : null;

  return {
    organizationId: org?.id ?? null,
    monthlyCapDisplay:
      capNanos !== null ? `$${(capNanos / 1e9).toFixed(2)}` : "",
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
    const raw = String(form.get("monthlyCap") || "")
      .replace(/[$,\s]/g, "")
      .trim();
    let aiCapNanos: number | null = null;
    if (raw) {
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0 || num > 10_000) {
        return fail(400, {
          error: "Enter a dollar amount from $0 to $10,000.",
        });
      }
      aiCapNanos = Math.round(num * 100) * 10_000_000;
    }

    const [userRow] = await locals.db
      .select({ settings: user.settings })
      .from(user)
      .where(eq(user.id, locals.user.id))
      .limit(1);
    const current = readSettingsRecord(userRow?.settings);
    const next = { ...current, aiCapNanos };

    await locals.db
      .update(user)
      .set({ settings: next })
      .where(eq(user.id, locals.user.id));

    return { saved: true };
  },
};
