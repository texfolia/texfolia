import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";
import { Pool } from "pg";
import type Stripe from "stripe";

import {
  assertBillingScope,
  getAvailablePrepaidBalanceNanos,
  getPrepaidBalanceNanos,
  handleStripeCreditEvent,
  NANOS_PER_CENT,
  readAutoRefillConfig,
  recordUsageAndMaybeAutoRefill,
  reserveCompileBudget,
  reservePrepaidTopUp,
  runAutoRefillIfDue,
  saveAutoRefillConfig,
  settleCompileReservation,
  syncOrganizationSeats,
  TOP_UP_METADATA_KEY,
} from "./billing";
import { createDb, type Db } from "./db/index";
import {
  creditEntry,
  member,
  organization,
  stripeWebhookEvent,
  subscription,
  user,
} from "./db/schema";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5432/postgres";

async function hasDatabase() {
  if (process.env.DATABASE_URL) return true;
  const pool = new Pool({
    connectionString: DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 500,
  });
  try {
    await pool.query('SELECT 1 FROM "stripe_webhook_event" LIMIT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end().catch(() => {});
  }
}

const runDbTests = await hasDatabase();

describe("organization billing scope rules", () => {
  test("enforces monthly organization-scoped Pro and Team plans", () => {
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "pro", customerType: "organization" },
      }),
    ).not.toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "team", customerType: "organization" },
      }),
    ).not.toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "pro", customerType: "user" },
      }),
    ).toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "team", customerType: "user" },
      }),
    ).toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "pro", customerType: "organization", seats: 2 },
      }),
    ).toThrow();
    expect(() =>
      assertBillingScope({
        path: "/subscription/upgrade",
        body: { plan: "pro", customerType: "organization", annual: true },
      }),
    ).toThrow();
  });
});

describe.skipIf(!runDbTests)(
  "Stripe billing, org credit ledger, compile settlement, and seat sync",
  () => {
    let db: Db;
    const testUserId = `billing-test-user-${crypto.randomUUID()}`;
    const extraMember1 = `billing-test-m1-${crypto.randomUUID()}`;
    const extraMember2 = `billing-test-m2-${crypto.randomUUID()}`;
    const personalOrgId = `billing-test-personal-${crypto.randomUUID()}`;
    const teamOrgId = `billing-test-org-${crypto.randomUUID()}`;
    const stripeCustomerId = `cus_test_${crypto.randomUUID().slice(0, 8)}`;

    beforeAll(async () => {
      db = createDb(DATABASE_URL);
      const now = new Date();
      await db.insert(user).values([
        {
          id: testUserId,
          name: "Billing Owner",
          email: `${testUserId}@example.com`,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: extraMember1,
          name: "Member One",
          email: `${extraMember1}@example.com`,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: extraMember2,
          name: "Member Two",
          email: `${extraMember2}@example.com`,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        },
      ]);
      await db.insert(organization).values([
        {
          id: personalOrgId,
          name: "Billing Owner's Workspace",
          slug: `personal-${crypto.randomUUID().slice(0, 8)}`,
          metadata: JSON.stringify({ personal: true, ownerUserId: testUserId }),
          stripeCustomerId,
          createdAt: now,
        },
        {
          id: teamOrgId,
          name: "Billing Test Org",
          slug: `billing-org-${crypto.randomUUID().slice(0, 8)}`,
          stripeCustomerId: `cus_org_${crypto.randomUUID().slice(0, 8)}`,
          createdAt: now,
        },
      ]);
      await db.insert(member).values([
        {
          id: crypto.randomUUID(),
          organizationId: personalOrgId,
          userId: testUserId,
          role: "owner",
          createdAt: now,
        },
        {
          id: crypto.randomUUID(),
          organizationId: teamOrgId,
          userId: testUserId,
          role: "owner",
          createdAt: now,
        },
        {
          id: crypto.randomUUID(),
          organizationId: teamOrgId,
          userId: extraMember1,
          role: "member",
          createdAt: now,
        },
        {
          id: crypto.randomUUID(),
          organizationId: teamOrgId,
          userId: extraMember2,
          role: "member",
          createdAt: now,
        },
      ]);
    });

    afterAll(async () => {
      await db
        .delete(creditEntry)
        .where(eq(creditEntry.accountId, personalOrgId));
      await db.delete(creditEntry).where(eq(creditEntry.accountId, teamOrgId));
      await db
        .delete(subscription)
        .where(eq(subscription.referenceId, personalOrgId));
      await db
        .delete(subscription)
        .where(eq(subscription.referenceId, teamOrgId));
      await db.delete(organization).where(eq(organization.id, personalOrgId));
      await db.delete(organization).where(eq(organization.id, teamOrgId));
      await db.delete(user).where(eq(user.id, testUserId));
      await db.delete(user).where(eq(user.id, extraMember1));
      await db.delete(user).where(eq(user.id, extraMember2));
      await db
        .delete(stripeWebhookEvent)
        .where(eq(stripeWebhookEvent.eventId, `evt_pi_ok_${personalOrgId}`));
      await db.$client.end();
    });

    test("syncs organization Team subscription seats to member count", async () => {
      const stripeSubId = `sub_team_${crypto.randomUUID().slice(0, 8)}`;
      await db.insert(subscription).values({
        id: crypto.randomUUID(),
        plan: "team",
        referenceId: teamOrgId,
        stripeCustomerId: "cus_org_team",
        stripeSubscriptionId: stripeSubId,
        status: "active",
        seats: 1,
        cancelAtPeriodEnd: false,
      });

      let stripeQuantity = 1;
      let updateCalls = 0;
      const mockStripe = {
        subscriptions: {
          async retrieve() {
            return {
              id: stripeSubId,
              status: "active",
              items: {
                data: [
                  {
                    id: "si_team_1",
                    quantity: stripeQuantity,
                    price: { id: "price_team_test" },
                  },
                ],
              },
            };
          },
          async update(
            _id: string,
            params: { items: { id: string; quantity: number }[] },
          ) {
            updateCalls++;
            stripeQuantity = params.items[0]!.quantity;
            return {
              id: stripeSubId,
              items: {
                data: [
                  {
                    id: "si_team_1",
                    quantity: stripeQuantity,
                    price: { id: "price_team_test" },
                  },
                ],
              },
            };
          },
        },
      } as unknown as Pick<Stripe, "subscriptions">;

      const repair = await syncOrganizationSeats(
        db,
        mockStripe,
        teamOrgId,
        "price_team_test",
      );
      expect(repair).toEqual({ members: 3, outcome: "repaired" });
      expect(updateCalls).toBe(1);
      expect(stripeQuantity).toBe(3);

      const secondCheck = await syncOrganizationSeats(
        db,
        mockStripe,
        teamOrgId,
        "price_team_test",
      );
      expect(secondCheck).toEqual({ members: 3, outcome: "in_sync" });
      expect(updateCalls).toBe(1);
    });

    test("settles prepaid top-up, incremental partial refunds, auto-refill, and failed auto-refill", async () => {
      const { entry } = await reservePrepaidTopUp(db, {
        organizationId: personalOrgId,
        amountCents: 2000,
        auto: false,
        savePaymentMethod: true,
        stripeCustomerId,
      });
      expect(await getPrepaidBalanceNanos(db, personalOrgId)).toBe(0n);

      const okEvent = {
        id: `evt_pi_ok_${personalOrgId}`,
        type: "payment_intent.succeeded",
        data: {
          object: {
            id: "pi_test_topup",
            status: "succeeded",
            amount_received: 2000,
            currency: "usd",
            customer: stripeCustomerId,
            setup_future_usage: "off_session",
            payment_method: "pm_card_visa",
            metadata: { [TOP_UP_METADATA_KEY]: entry.id },
          },
        },
      } as unknown as Stripe.Event;

      await handleStripeCreditEvent(db, okEvent);
      // Duplicate webhook event is idempotent
      await handleStripeCreditEvent(db, okEvent);

      expect(await getPrepaidBalanceNanos(db, personalOrgId)).toBe(
        2000n * NANOS_PER_CENT,
      );
      const refillCfg = await readAutoRefillConfig(db, personalOrgId);
      expect(refillCfg.paymentMethod).toBe("pm_card_visa");

      // First partial refund $5 -> net $15
      await handleStripeCreditEvent(db, {
        id: `evt_refund_1_${personalOrgId}`,
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_test_1",
            amount: 2000,
            amount_refunded: 500,
            currency: "usd",
            customer: stripeCustomerId,
            payment_intent: "pi_test_topup",
            metadata: { [TOP_UP_METADATA_KEY]: entry.id },
          },
        },
      } as unknown as Stripe.Event);

      // Second partial refund (cumulative $10) -> only incremental $5 deducted -> net $10
      await handleStripeCreditEvent(db, {
        id: `evt_refund_2_${personalOrgId}`,
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_test_1",
            amount: 2000,
            amount_refunded: 1000,
            currency: "usd",
            customer: stripeCustomerId,
            payment_intent: "pi_test_topup",
            metadata: { [TOP_UP_METADATA_KEY]: entry.id },
          },
        },
      } as unknown as Stripe.Event);

      expect(await getPrepaidBalanceNanos(db, personalOrgId)).toBe(
        1000n * NANOS_PER_CENT,
      );

      // Enable auto-refill below $20.00 -> refills $25.00 -> net $35.00
      await saveAutoRefillConfig(db, personalOrgId, {
        enabled: true,
        thresholdCents: 2000,
        amountCents: 2500,
      });

      const mockStripePi = {
        paymentIntents: {
          async create(params: {
            amount: number;
            customer: string;
            payment_method: string;
            metadata: Record<string, string>;
          }) {
            return {
              id: `pi_auto_refill_${crypto.randomUUID().slice(0, 6)}`,
              status: "succeeded",
              amount_received: params.amount,
              currency: "usd",
              customer: params.customer,
              payment_method: params.payment_method,
              setup_future_usage: null,
              metadata: params.metadata,
            };
          },
        },
      } as unknown as Pick<Stripe, "paymentIntents">;

      const autoResult = await runAutoRefillIfDue(db, mockStripePi, {
        organizationId: personalOrgId,
        stripeCustomerId,
      });
      expect(autoResult.triggered).toBe(true);
      expect(await getPrepaidBalanceNanos(db, personalOrgId)).toBe(
        3500n * NANOS_PER_CENT,
      );

      // Failed auto-refill webhook disables auto-refill with lastError
      const { entry: failingAuto } = await reservePrepaidTopUp(db, {
        organizationId: personalOrgId,
        amountCents: 2500,
        auto: true,
        savePaymentMethod: false,
        stripeCustomerId,
        paymentMethod: "pm_card_visa",
      });
      await handleStripeCreditEvent(db, {
        id: `evt_pi_fail_${personalOrgId}`,
        type: "payment_intent.payment_failed",
        data: {
          object: {
            id: "pi_auto_fail",
            metadata: { [TOP_UP_METADATA_KEY]: failingAuto.id },
          },
        },
      } as unknown as Stripe.Event);

      const afterFail = await readAutoRefillConfig(db, personalOrgId);
      expect(afterFail.enabled).toBe(false);
      expect(afterFail.lastError).toContain("Auto-refill payment failed");
    });

    test("reserves and settles compile time idempotently and voids infra failures", async () => {
      const resId1 = `compile:test-${crypto.randomUUID()}`;
      const reserved = await reserveCompileBudget(db, {
        reservationId: resId1,
        organizationId: personalOrgId,
        maxDurationMs: 60_000,
      });
      expect(reserved.ok).toBe(true);

      // Settle billable LaTeX failure (5s actual compiler time)
      const settled = await settleCompileReservation(db, {
        reservationId: resId1,
        organizationId: personalOrgId,
        compileMs: 5000,
        billable: true,
        outcome: "latex_error",
      });
      expect(settled.settled).toBe(true);
      expect(settled.billableSeconds).toBe(5);

      // Double settlement is a no-op
      const doubleSettled = await settleCompileReservation(db, {
        reservationId: resId1,
        organizationId: personalOrgId,
        compileMs: 5000,
        billable: true,
        outcome: "latex_error",
      });
      expect(doubleSettled.settled).toBe(false);

      // Infra failure voids reservation with 0 billable seconds
      const resId2 = `compile:test-${crypto.randomUUID()}`;
      await reserveCompileBudget(db, {
        reservationId: resId2,
        organizationId: personalOrgId,
        maxDurationMs: 60_000,
      });
      const voided = await settleCompileReservation(db, {
        reservationId: resId2,
        organizationId: personalOrgId,
        compileMs: 0,
        billable: false,
        outcome: "infra_error",
      });
      expect(voided.settled).toBe(true);
      expect(voided.billableSeconds).toBe(0);
      expect(voided.chargedNanos).toBe(0n);
      expect(
        await getAvailablePrepaidBalanceNanos(db, personalOrgId),
      ).toBeGreaterThanOrEqual(0n);
    });

    test("triggers auto-refill from usage recording when balance drops below threshold", async () => {
      await saveAutoRefillConfig(db, personalOrgId, {
        enabled: true,
        thresholdCents: 3000,
        amountCents: 2500,
        paymentMethod: "pm_card_visa",
        lastError: null,
      });

      const mockStripePi = {
        paymentIntents: {
          async create(params: {
            amount: number;
            customer: string;
            payment_method: string;
            metadata: Record<string, string>;
          }) {
            return {
              id: `pi_usage_refill_${crypto.randomUUID().slice(0, 6)}`,
              status: "succeeded",
              amount_received: params.amount,
              currency: "usd",
              customer: params.customer,
              payment_method: params.payment_method,
              setup_future_usage: null,
              metadata: params.metadata,
            };
          },
        },
      } as unknown as Pick<Stripe, "paymentIntents">;

      const res = await recordUsageAndMaybeAutoRefill(db, {
        organizationId: personalOrgId,
        meter: "compile",
        costNanos: 1000n * NANOS_PER_CENT,
        units: 60n,
        userId: testUserId,
        stripeClient: mockStripePi,
      });

      expect(res.autoRefillTriggered).toBe(true);
      expect(await getPrepaidBalanceNanos(db, personalOrgId)).toBe(
        5000n * NANOS_PER_CENT,
      );
    });
  },
);
