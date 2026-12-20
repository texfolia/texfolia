import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";
import { Pool } from "pg";
import type Stripe from "stripe";

import {
  assertBillingScope,
  getPrepaidBalanceNanos,
  handleStripeEvent,
  NANOS_PER_CENT,
  readAutoRefillConfig,
  recordUsageAndMaybeAutoRefill,
  reservePrepaidTopUp,
  runAutoRefillIfDue,
  saveAutoRefillConfig,
  syncOrganizationSeats,
  TOP_UP_METADATA_KEY,
} from "./billing";
import { createDb, type Db } from "./db/index";
import {
  creditEntry,
  member,
  organization,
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
    await pool.query('SELECT 1 FROM "user" LIMIT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end().catch(() => {});
  }
}

const runDbTests = await hasDatabase();

describe.skipIf(!runDbTests)(
  "Stripe billing, webhooks, seat sync, and prepaid auto-refill",
  () => {
    let db: Db;
    const testUserId = `billing-test-user-${crypto.randomUUID()}`;
    const extraMember1 = `billing-test-m1-${crypto.randomUUID()}`;
    const extraMember2 = `billing-test-m2-${crypto.randomUUID()}`;
    const testOrgId = `billing-test-org-${crypto.randomUUID()}`;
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
          stripeCustomerId,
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
      await db.insert(organization).values({
        id: testOrgId,
        name: "Billing Test Org",
        slug: `billing-org-${crypto.randomUUID().slice(0, 8)}`,
        stripeCustomerId: `cus_org_${crypto.randomUUID().slice(0, 8)}`,
        createdAt: now,
      });
      await db.insert(member).values([
        {
          id: crypto.randomUUID(),
          organizationId: testOrgId,
          userId: testUserId,
          role: "owner",
          createdAt: now,
        },
        {
          id: crypto.randomUUID(),
          organizationId: testOrgId,
          userId: extraMember1,
          role: "member",
          createdAt: now,
        },
        {
          id: crypto.randomUUID(),
          organizationId: testOrgId,
          userId: extraMember2,
          role: "member",
          createdAt: now,
        },
      ]);
    });

    afterAll(async () => {
      await db.delete(creditEntry).where(eq(creditEntry.accountId, testUserId));
      await db
        .delete(subscription)
        .where(eq(subscription.referenceId, testUserId));
      await db
        .delete(subscription)
        .where(eq(subscription.referenceId, testOrgId));
      await db.delete(organization).where(eq(organization.id, testOrgId));
      await db.delete(user).where(eq(user.id, testUserId));
      await db.delete(user).where(eq(user.id, extraMember1));
      await db.delete(user).where(eq(user.id, extraMember2));
      await db.$client.end();
    });

    test("enforces Pro (personal) and Team (organization) billing scope rules", () => {
      expect(() =>
        assertBillingScope({
          path: "/subscription/upgrade",
          body: { plan: "pro", customerType: "user" },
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
          body: { plan: "pro", customerType: "organization" },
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
          body: { plan: "pro", customerType: "user", annual: true },
        }),
      ).toThrow();
    });

    test("processes Stripe personal Pro subscription lifecycle webhooks", async () => {
      const stripeSubId = `sub_pro_${crypto.randomUUID().slice(0, 8)}`;
      const baseSub = {
        id: stripeSubId,
        customer: stripeCustomerId,
        status: "active",
        cancel_at_period_end: false,
        metadata: {
          referenceId: testUserId,
          userId: testUserId,
          customerType: "user",
          plan: "pro",
        },
        items: {
          data: [{ id: "si_pro_1", quantity: 1, price: { id: "price_pro" } }],
        },
      } as unknown as Stripe.Subscription;

      await handleStripeEvent(db, {
        id: "evt_sub_created",
        type: "customer.subscription.created",
        data: { object: baseSub },
      } as unknown as Stripe.Event);

      const [created] = await db
        .select()
        .from(subscription)
        .where(eq(subscription.stripeSubscriptionId, stripeSubId));
      expect(created?.plan).toBe("pro");
      expect(created?.status).toBe("active");
      expect(created?.seats).toBe(1);

      await handleStripeEvent(db, {
        id: "evt_sub_updated",
        type: "customer.subscription.updated",
        data: { object: { ...baseSub, cancel_at_period_end: true } },
      } as unknown as Stripe.Event);

      const [updated] = await db
        .select()
        .from(subscription)
        .where(eq(subscription.stripeSubscriptionId, stripeSubId));
      expect(updated?.cancelAtPeriodEnd).toBe(true);

      await handleStripeEvent(db, {
        id: "evt_sub_deleted",
        type: "customer.subscription.deleted",
        data: { object: baseSub },
      } as unknown as Stripe.Event);

      const [deleted] = await db
        .select()
        .from(subscription)
        .where(eq(subscription.stripeSubscriptionId, stripeSubId));
      expect(deleted?.status).toBe("canceled");
    });

    test("syncs organization Team subscription seats to member count", async () => {
      const stripeSubId = `sub_team_${crypto.randomUUID().slice(0, 8)}`;
      await handleStripeEvent(db, {
        id: "evt_team_created",
        type: "customer.subscription.created",
        data: {
          object: {
            id: stripeSubId,
            customer: "cus_org_team",
            status: "active",
            cancel_at_period_end: false,
            metadata: {
              referenceId: testOrgId,
              organizationId: testOrgId,
              customerType: "organization",
              plan: "team",
            },
            items: {
              data: [
                {
                  id: "si_team_1",
                  quantity: 1,
                  price: { id: "price_team_test" },
                },
              ],
            },
          },
        },
      } as unknown as Stripe.Event);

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
        testOrgId,
        "price_team_test",
      );
      expect(repair).toEqual({ members: 3, outcome: "repaired" });
      expect(updateCalls).toBe(1);
      expect(stripeQuantity).toBe(3);

      const [subRow] = await db
        .select()
        .from(subscription)
        .where(eq(subscription.stripeSubscriptionId, stripeSubId));
      expect(subRow?.seats).toBe(3);

      const secondCheck = await syncOrganizationSeats(
        db,
        mockStripe,
        testOrgId,
        "price_team_test",
      );
      expect(secondCheck).toEqual({ members: 3, outcome: "in_sync" });
      expect(updateCalls).toBe(1);
    });

    test("settles prepaid top-up, refunds, auto-refill, and failed auto-refill webhooks", async () => {
      const { entry } = await reservePrepaidTopUp(db, {
        accountId: testUserId,
        amountCents: 2000,
        auto: false,
        savePaymentMethod: true,
        stripeCustomerId,
      });
      expect(await getPrepaidBalanceNanos(db, testUserId)).toBe(0n);

      await handleStripeEvent(db, {
        id: "evt_pi_ok",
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
      } as unknown as Stripe.Event);

      expect(await getPrepaidBalanceNanos(db, testUserId)).toBe(
        2000n * NANOS_PER_CENT,
      );
      const refillCfg = await readAutoRefillConfig(db, testUserId, false);
      expect(refillCfg.paymentMethod).toBe("pm_card_visa");

      // Partial refund of $5.00 -> net $15.00
      await handleStripeEvent(db, {
        id: "evt_charge_refund",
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

      expect(await getPrepaidBalanceNanos(db, testUserId)).toBe(
        1500n * NANOS_PER_CENT,
      );

      // Enable auto-refill below $20.00 -> refills $25.00 -> net $40.00
      await saveAutoRefillConfig(db, testUserId, false, {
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
              id: "pi_auto_refill_1",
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
        accountId: testUserId,
        isOrg: false,
        stripeCustomerId,
      });
      expect(autoResult.triggered).toBe(true);
      expect(await getPrepaidBalanceNanos(db, testUserId)).toBe(
        4000n * NANOS_PER_CENT,
      );

      // Failed auto-refill webhook disables auto-refill with lastError
      const { entry: failingAuto } = await reservePrepaidTopUp(db, {
        accountId: testUserId,
        amountCents: 2500,
        auto: true,
        savePaymentMethod: false,
        stripeCustomerId,
        paymentMethod: "pm_card_visa",
      });
      await handleStripeEvent(db, {
        id: "evt_pi_fail",
        type: "payment_intent.payment_failed",
        data: {
          object: {
            id: "pi_auto_fail",
            metadata: { [TOP_UP_METADATA_KEY]: failingAuto.id },
          },
        },
      } as unknown as Stripe.Event);

      const afterFail = await readAutoRefillConfig(db, testUserId, false);
      expect(afterFail.enabled).toBe(false);
      expect(afterFail.lastError).toContain("Auto-refill payment failed");
    });

    test("triggers auto-refill from actual usage recording when balance drops below threshold", async () => {
      // Re-enable auto-refill below $35.00 (current balance is $40.00), then spend $10.00 in compile usage -> drops to $30.00 -> refills $25.00 -> net $55.00
      await saveAutoRefillConfig(db, testUserId, false, {
        enabled: true,
        thresholdCents: 3500,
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
              id: "pi_usage_auto_refill",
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
        accountId: testUserId,
        isOrg: false,
        meter: "compile",
        costNanos: 1000n * NANOS_PER_CENT,
        units: 1n,
        userId: testUserId,
        stripeClient: mockStripePi,
      });

      expect(res.autoRefillTriggered).toBe(true);
      expect(await getPrepaidBalanceNanos(db, testUserId)).toBe(
        5500n * NANOS_PER_CENT,
      );
    });
  },
);
