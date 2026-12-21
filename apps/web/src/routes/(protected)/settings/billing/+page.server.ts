import {
  ORIGIN,
  STRIPE_PRO_PRICE_ID,
  STRIPE_SECRET_KEY,
  STRIPE_TEAM_PRICE_ID,
} from "$app/env/private";
import { fail, redirect } from "@sveltejs/kit";
import { count, desc, eq } from "drizzle-orm";
import Stripe from "stripe";

import {
  ensureOrganizationStripeCustomer,
  getPrepaidBalanceNanos,
  readAutoRefillConfig,
  saveAutoRefillConfig,
  startPrepaidTopUpCheckout,
  syncOrganizationSeats,
} from "#lib/server/billing.ts";
import { member, organization, subscription } from "#lib/server/db/schema.ts";
import {
  isOrganizationAdmin,
  listUserOrganizations,
  resolveUserOrganization,
} from "#lib/server/organizations.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const userId = locals.user!.id;
  await resolveUserOrganization(locals.db, userId);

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
      stripeEnabled: Boolean(STRIPE_SECRET_KEY),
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
    stripeEnabled: Boolean(STRIPE_SECRET_KEY),
  };
};

async function requireAdminOrg(
  db: App.Locals["db"],
  userId: string,
  form: FormData,
) {
  const requestedId = String(form.get("organizationId") || "").trim() || null;
  const org = await resolveUserOrganization(db, userId, requestedId);
  if (!org) return null;
  const isAdmin = await isOrganizationAdmin(db, org.id, userId);
  return isAdmin ? org : null;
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

    if (!STRIPE_SECRET_KEY || !priceId) {
      return fail(400, {
        error:
          plan === "team"
            ? "Configure STRIPE_SECRET_KEY and STRIPE_TEAM_PRICE_ID for Team checkout."
            : "Configure STRIPE_SECRET_KEY and STRIPE_PRO_PRICE_ID for Pro checkout.",
      });
    }

    const [cnt] = await locals.db
      .select({ total: count() })
      .from(member)
      .where(eq(member.organizationId, org.id));
    const quantity = plan === "team" ? Math.max(1, Number(cnt?.total ?? 1)) : 1;

    const stripe = new Stripe(STRIPE_SECRET_KEY);
    const customerId = await ensureOrganizationStripeCustomer(
      locals.db,
      stripe,
      {
        organizationId: org.id,
        name: org.name,
        email: locals.user.email,
      },
    );

    const returnUrl = `${ORIGIN}/settings/billing?organizationId=${encodeURIComponent(org.id)}`;
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [{ price: priceId, quantity }],
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      customer_update: { name: "auto", address: "auto" },
      subscription_data: {
        metadata: {
          referenceId: org.id,
          organizationId: org.id,
          customerType: "organization",
          plan,
        },
      },
      success_url: `${returnUrl}&upgraded=1`,
      cancel_url: returnUrl,
    });

    if (session.url) throw redirect(303, session.url);
    return fail(500, { error: "Could not start Stripe checkout." });
  },

  portal: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    if (!STRIPE_SECRET_KEY)
      return fail(400, { error: "Stripe is not configured." });
    const form = await request.formData();
    const org = await requireAdminOrg(locals.db, locals.user.id, form);
    if (!org) {
      return fail(403, { error: "Only workspace admins can manage billing." });
    }

    const [[sub], [orgRow]] = await Promise.all([
      locals.db
        .select({ stripeCustomerId: subscription.stripeCustomerId })
        .from(subscription)
        .where(eq(subscription.referenceId, org.id))
        .limit(1),
      locals.db
        .select({ stripeCustomerId: organization.stripeCustomerId })
        .from(organization)
        .where(eq(organization.id, org.id))
        .limit(1),
    ]);

    const stripeCustomerId =
      sub?.stripeCustomerId ?? orgRow?.stripeCustomerId ?? null;
    if (!stripeCustomerId) {
      return fail(400, {
        error: "No Stripe customer found for this workspace.",
      });
    }

    const stripe = new Stripe(STRIPE_SECRET_KEY);
    const portal = await stripe.billingPortal.sessions.create({
      customer: stripeCustomerId,
      return_url: `${ORIGIN}/settings/billing?organizationId=${encodeURIComponent(org.id)}`,
    });
    throw redirect(303, portal.url);
  },

  syncSeats: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const org = await requireAdminOrg(locals.db, locals.user.id, form);
    if (!org) {
      return fail(403, { error: "Only organization admins can sync seats." });
    }
    if (!STRIPE_SECRET_KEY || !STRIPE_TEAM_PRICE_ID) {
      return fail(400, { error: "Stripe Team price is not configured." });
    }
    const stripe = new Stripe(STRIPE_SECRET_KEY);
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
    if (!STRIPE_SECRET_KEY)
      return fail(400, { error: "Stripe is not configured." });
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
    const stripe = new Stripe(STRIPE_SECRET_KEY);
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
