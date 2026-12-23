import {
  ORIGIN,
  STRIPE_PRO_PRICE_ID,
  STRIPE_TEAM_PRICE_ID,
} from "$app/env/private";
import { fail, redirect } from "@sveltejs/kit";
import { isAPIError } from "better-auth/api";
import { desc, eq } from "drizzle-orm";

import {
  getPrepaidBalanceNanos,
  readAutoRefillConfig,
  saveAutoRefillConfig,
} from "#lib/server/billing/ledger.ts";
import { getStripeClient } from "#lib/server/billing/stripe-client.ts";
import {
  startPrepaidTopUpCheckout,
  syncOrganizationSeats,
} from "#lib/server/billing/stripe.ts";
import { organization, subscription } from "#lib/server/db/schema.ts";
import {
  listUserOrganizations,
  resolveUserOrganization,
} from "#lib/server/organizations.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const userId = locals.user!.id;
  const allOrgs = await listUserOrganizations(locals.db, userId);
  const adminOrgs = allOrgs.filter(
    (o) => o.role === "owner" || o.role === "admin",
  );
  const requestedOrgId = url.searchParams.get("organizationId");
  const activeOrg =
    (requestedOrgId
      ? adminOrgs.find((o) => o.id === requestedOrgId)
      : undefined) ??
    adminOrgs.find((o) => o.isPersonal) ??
    adminOrgs[0];

  if (!activeOrg) {
    return {
      scopeId: "",
      isPersonal: true,
      activeOrgName: "Workspace",
      adminOrgs: [],
      plan: "free",
      status: "active",
      seats: 1,
      orgMembers: 1,
      cancelAtPeriodEnd: false,
      stripeCustomerId: null,
      balanceUsd: "0.00",
      autoRefill: {
        enabled: false,
        thresholdCents: 500,
        amountCents: 2000,
        paymentMethod: null,
        lastError: null,
      },
      stripeEnabled: Boolean(getStripeClient()),
    };
  }

  const [subs, balanceNanos, autoRefill, [orgRow]] = await Promise.all([
    locals.db
      .select()
      .from(subscription)
      .where(eq(subscription.referenceId, activeOrg.id))
      .orderBy(desc(subscription.periodEnd))
      .limit(5),
    getPrepaidBalanceNanos(locals.db, activeOrg.id),
    readAutoRefillConfig(locals.db, activeOrg.id),
    locals.db
      .select({ stripeCustomerId: organization.stripeCustomerId })
      .from(organization)
      .where(eq(organization.id, activeOrg.id))
      .limit(1),
  ]);

  const activeSub =
    subs.find((s) => s.status === "active" || s.status === "trialing") ??
    subs[0] ??
    null;

  return {
    scopeId: activeOrg.id,
    isPersonal: activeOrg.isPersonal,
    activeOrgName: activeOrg.name,
    adminOrgs: adminOrgs.map((o) => ({
      id: o.id,
      name: o.name,
      isPersonal: o.isPersonal,
    })),
    plan: activeSub?.plan ?? "free",
    status: activeSub?.status ?? "active",
    seats: activeSub?.seats ?? activeOrg.memberCount,
    orgMembers: activeOrg.memberCount,
    cancelAtPeriodEnd: Boolean(activeSub?.cancelAtPeriodEnd),
    stripeCustomerId:
      activeSub?.stripeCustomerId ?? orgRow?.stripeCustomerId ?? null,
    balanceUsd: (Number(balanceNanos) / 1e9).toFixed(2),
    autoRefill,
    stripeEnabled: Boolean(getStripeClient()),
  };
};

async function requireAdminOrg(
  db: App.Locals["db"],
  userId: string,
  form: FormData,
) {
  const requestedId = String(form.get("organizationId") || "").trim() || null;
  const org = await resolveUserOrganization(db, userId, requestedId);
  return org?.role === "owner" || org?.role === "admin" ? org : null;
}

export const actions: Actions = {
  checkout: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const org = await requireAdminOrg(locals.db, locals.user.id, form);
    if (!org) {
      return fail(403, {
        error: "Only workspace owners or admins can manage billing.",
      });
    }

    const plan = org.isPersonal ? "pro" : "team";
    const priceId =
      plan === "team" ? STRIPE_TEAM_PRICE_ID : STRIPE_PRO_PRICE_ID;

    const stripe = getStripeClient();
    if (!stripe || !priceId) {
      return fail(400, {
        error:
          plan === "team"
            ? "Configure Stripe credentials and STRIPE_TEAM_PRICE_ID for Team checkout."
            : "Configure Stripe credentials and STRIPE_PRO_PRICE_ID for Pro checkout.",
      });
    }

    const returnUrl = `${ORIGIN}/settings/billing?organizationId=${encodeURIComponent(org.id)}`;
    const session = await locals.auth.api.upgradeSubscription({
      headers: request.headers,
      body: {
        plan,
        customerType: "organization",
        referenceId: org.id,
        successUrl: `${returnUrl}&upgraded=1`,
        cancelUrl: returnUrl,
        returnUrl,
        disableRedirect: true,
      },
    });

    if (session.url) throw redirect(303, session.url);
    return fail(500, { error: "Could not start Stripe checkout." });
  },

  portal: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const stripe = getStripeClient();
    if (!stripe) return fail(400, { error: "Stripe is not configured." });
    const form = await request.formData();
    const org = await requireAdminOrg(locals.db, locals.user.id, form);
    if (!org) {
      return fail(403, { error: "Only workspace admins can manage billing." });
    }

    let portalUrl: string;
    try {
      const portal = await locals.auth.api.createBillingPortal({
        headers: request.headers,
        body: {
          customerType: "organization",
          referenceId: org.id,
          returnUrl: `${ORIGIN}/settings/billing?organizationId=${encodeURIComponent(org.id)}`,
          disableRedirect: true,
        },
      });
      portalUrl = portal.url;
    } catch (err) {
      if (!isAPIError(err)) throw err;
      return fail(err.statusCode, {
        error: err.body?.message ?? "Could not open the billing portal.",
      });
    }
    redirect(303, portalUrl);
  },

  syncSeats: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const org = await requireAdminOrg(locals.db, locals.user.id, form);
    if (!org) {
      return fail(403, { error: "Only organization admins can sync seats." });
    }
    const stripe = getStripeClient();
    if (!stripe || !STRIPE_TEAM_PRICE_ID) {
      return fail(400, { error: "Stripe Team price is not configured." });
    }
    const res = await syncOrganizationSeats(
      locals.db,
      stripe,
      org.id,
      STRIPE_TEAM_PRICE_ID,
    );
    return { seatSync: res };
  },

  topUp: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const stripe = getStripeClient();
    if (!stripe) return fail(400, { error: "Stripe is not configured." });
    const form = await request.formData();
    const org = await requireAdminOrg(locals.db, locals.user.id, form);
    if (!org) {
      return fail(403, { error: "Only workspace admins can top up credits." });
    }

    const amountUsd = Number(form.get("amountUsd") || 10);
    const amountCents = Math.round(amountUsd * 100);
    if (
      !Number.isFinite(amountCents) ||
      amountCents < 500 ||
      amountCents > 500_000
    ) {
      return fail(400, {
        error: "Enter a top-up amount between $5 and $5,000.",
      });
    }
    const savePaymentMethod = form.get("savePaymentMethod") === "on";
    const { url } = await startPrepaidTopUpCheckout(locals.db, stripe, {
      organizationId: org.id,
      email: locals.user.email,
      name: org.name,
      amountCents,
      savePaymentMethod,
      origin: ORIGIN,
    });
    if (url) throw redirect(303, url);
    return fail(500, { error: "Could not start top-up checkout." });
  },

  saveAutoRefill: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const org = await requireAdminOrg(locals.db, locals.user.id, form);
    if (!org) {
      return fail(403, {
        error: "Only workspace admins can update auto-refill.",
      });
    }

    const enabled = form.get("enabled") === "on";
    const thresholdUsd = Number(form.get("thresholdUsd") || 5);
    const amountUsd = Number(form.get("amountUsd") || 20);
    const thresholdCents = Math.max(100, Math.round(thresholdUsd * 100));
    const amountCents = Math.max(500, Math.round(amountUsd * 100));

    await saveAutoRefillConfig(locals.db, org.id, {
      enabled,
      thresholdCents,
      amountCents,
      lastError: null,
    });
    return { autoRefillSaved: true };
  },
};
