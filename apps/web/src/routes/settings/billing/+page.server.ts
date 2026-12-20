import {
  ORIGIN,
  STRIPE_PRO_PRICE_ID,
  STRIPE_SECRET_KEY,
  STRIPE_TEAM_PRICE_ID,
} from "$app/env/private";
import { fail, redirect } from "@sveltejs/kit";
import { and, count, desc, eq } from "drizzle-orm";
import Stripe from "stripe";

import {
  getPrepaidBalanceNanos,
  readAutoRefillConfig,
  saveAutoRefillConfig,
  startPrepaidTopUpCheckout,
  syncOrganizationSeats,
} from "#lib/server/billing.ts";
import { member, organization, subscription } from "#lib/server/db/schema.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const userId = locals.user!.id;
  const orgs = await locals.db
    .select({
      id: organization.id,
      name: organization.name,
      role: member.role,
      stripeCustomerId: organization.stripeCustomerId,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, userId));

  const adminOrgs = orgs.filter(
    (o) => o.role === "owner" || o.role === "admin",
  );
  const requestedOrgId = url.searchParams.get("organizationId");
  const activeOrg = requestedOrgId
    ? (adminOrgs.find((o) => o.id === requestedOrgId) ?? null)
    : null;
  const scopeId = activeOrg ? activeOrg.id : userId;
  const isOrg = Boolean(activeOrg);

  const [subs, balanceNanos, autoRefill, memberCountRow] = await Promise.all([
    locals.db
      .select()
      .from(subscription)
      .where(eq(subscription.referenceId, scopeId))
      .orderBy(desc(subscription.periodEnd))
      .limit(5),
    getPrepaidBalanceNanos(locals.db, scopeId),
    readAutoRefillConfig(locals.db, scopeId, isOrg),
    activeOrg
      ? locals.db
          .select({ total: count() })
          .from(member)
          .where(eq(member.organizationId, activeOrg.id))
          .then((r) => r[0])
      : Promise.resolve(null),
  ]);

  const activeSub =
    subs.find((s) => s.status === "active" || s.status === "trialing") ??
    subs[0] ??
    null;

  return {
    scopeId,
    isOrg,
    activeOrgName: activeOrg?.name ?? null,
    adminOrgs: adminOrgs.map((o) => ({ id: o.id, name: o.name })),
    plan: activeSub?.plan ?? "free",
    status: activeSub?.status ?? "active",
    seats:
      activeSub?.seats ?? (activeOrg ? Number(memberCountRow?.total ?? 1) : 1),
    orgMembers: activeOrg ? Number(memberCountRow?.total ?? 1) : null,
    cancelAtPeriodEnd: Boolean(activeSub?.cancelAtPeriodEnd),
    stripeCustomerId:
      activeSub?.stripeCustomerId ?? activeOrg?.stripeCustomerId ?? null,
    balanceUsd: (Number(balanceNanos) / 1e9).toFixed(2),
    autoRefill,
    stripeEnabled: Boolean(STRIPE_SECRET_KEY),
  };
};

export const actions: Actions = {
  checkout: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const orgId = String(form.get("organizationId") || "").trim() || null;
    const priceId = orgId ? STRIPE_TEAM_PRICE_ID : STRIPE_PRO_PRICE_ID;

    if (!STRIPE_SECRET_KEY || !priceId) {
      return fail(400, {
        error: orgId
          ? "Configure STRIPE_SECRET_KEY and STRIPE_TEAM_PRICE_ID for Team checkout."
          : "Configure STRIPE_SECRET_KEY and STRIPE_PRO_PRICE_ID for Pro checkout.",
      });
    }

    let quantity = 1;
    if (orgId) {
      const [m] = await locals.db
        .select({ role: member.role })
        .from(member)
        .where(
          and(
            eq(member.organizationId, orgId),
            eq(member.userId, locals.user.id),
          ),
        )
        .limit(1);
      if (!m || (m.role !== "owner" && m.role !== "admin")) {
        return fail(403, {
          error: "Only organization owners or admins can manage Team billing.",
        });
      }
      const [cnt] = await locals.db
        .select({ total: count() })
        .from(member)
        .where(eq(member.organizationId, orgId));
      quantity = Math.max(1, Number(cnt?.total ?? 1));
    }

    const stripe = new Stripe(STRIPE_SECRET_KEY);
    const returnUrl = orgId
      ? `${ORIGIN}/settings/billing?organizationId=${encodeURIComponent(orgId)}`
      : `${ORIGIN}/settings/billing`;

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer_email: locals.user.email,
      line_items: [{ price: priceId, quantity }],
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      subscription_data: {
        metadata: orgId
          ? {
              referenceId: orgId,
              organizationId: orgId,
              customerType: "organization",
              plan: "team",
            }
          : {
              referenceId: locals.user.id,
              userId: locals.user.id,
              customerType: "user",
              plan: "pro",
            },
      },
      success_url: `${returnUrl}${orgId ? "&" : "?"}upgraded=1`,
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
    const orgId = String(form.get("organizationId") || "").trim() || null;
    if (orgId) {
      const [m] = await locals.db
        .select({ role: member.role })
        .from(member)
        .where(
          and(
            eq(member.organizationId, orgId),
            eq(member.userId, locals.user.id),
          ),
        )
        .limit(1);
      if (!m || (m.role !== "owner" && m.role !== "admin")) {
        return fail(403, {
          error: "Only organization admins can manage billing.",
        });
      }
    }
    const scopeId = orgId ?? locals.user.id;

    const [sub] = await locals.db
      .select({ stripeCustomerId: subscription.stripeCustomerId })
      .from(subscription)
      .where(eq(subscription.referenceId, scopeId))
      .limit(1);
    if (!sub?.stripeCustomerId)
      return fail(400, { error: "No Stripe customer found for this scope." });

    const stripe = new Stripe(STRIPE_SECRET_KEY);
    const portal = await stripe.billingPortal.sessions.create({
      customer: sub.stripeCustomerId,
      return_url: orgId
        ? `${ORIGIN}/settings/billing?organizationId=${encodeURIComponent(orgId)}`
        : `${ORIGIN}/settings/billing`,
    });
    throw redirect(303, portal.url);
  },

  syncSeats: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    const form = await request.formData();
    const orgId = String(form.get("organizationId") || "").trim();
    if (!orgId) return fail(400, { error: "Organization required" });
    const [m] = await locals.db
      .select({ role: member.role })
      .from(member)
      .where(
        and(
          eq(member.organizationId, orgId),
          eq(member.userId, locals.user.id),
        ),
      )
      .limit(1);
    if (!m || (m.role !== "owner" && m.role !== "admin")) {
      return fail(403, { error: "Only organization admins can sync seats." });
    }
    if (!STRIPE_SECRET_KEY || !STRIPE_TEAM_PRICE_ID) {
      return fail(400, { error: "Stripe Team price is not configured." });
    }
    const stripe = new Stripe(STRIPE_SECRET_KEY);
    const res = await syncOrganizationSeats(
      locals.db,
      stripe,
      orgId,
      STRIPE_TEAM_PRICE_ID,
    );
    return { seatSync: res };
  },

  topUp: async ({ request, locals }) => {
    if (!locals.user) return fail(401, { error: "Unauthorized" });
    if (!STRIPE_SECRET_KEY)
      return fail(400, { error: "Stripe is not configured." });
    const form = await request.formData();
    const orgId = String(form.get("organizationId") || "").trim() || null;
    if (orgId) {
      const [m] = await locals.db
        .select({ role: member.role })
        .from(member)
        .where(
          and(
            eq(member.organizationId, orgId),
            eq(member.userId, locals.user.id),
          ),
        )
        .limit(1);
      if (!m || (m.role !== "owner" && m.role !== "admin")) {
        return fail(403, {
          error: "Only organization admins can top up credits.",
        });
      }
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
      accountId: orgId ?? locals.user.id,
      isOrg: Boolean(orgId),
      email: locals.user.email,
      name: locals.user.name,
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
    const orgId = String(form.get("organizationId") || "").trim() || null;
    if (orgId) {
      const [m] = await locals.db
        .select({ role: member.role })
        .from(member)
        .where(
          and(
            eq(member.organizationId, orgId),
            eq(member.userId, locals.user.id),
          ),
        )
        .limit(1);
      if (!m || (m.role !== "owner" && m.role !== "admin")) {
        return fail(403, {
          error: "Only organization admins can update auto-refill.",
        });
      }
    }
    const enabled = form.get("enabled") === "on";
    const thresholdUsd = Number(form.get("thresholdUsd") || 5);
    const amountUsd = Number(form.get("amountUsd") || 20);
    const thresholdCents = Math.max(100, Math.round(thresholdUsd * 100));
    const amountCents = Math.max(500, Math.round(amountUsd * 100));

    await saveAutoRefillConfig(
      locals.db,
      orgId ?? locals.user.id,
      Boolean(orgId),
      {
        enabled,
        thresholdCents,
        amountCents,
        lastError: null,
      },
    );
    return { autoRefillSaved: true };
  },
};
