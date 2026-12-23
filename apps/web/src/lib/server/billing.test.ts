import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { eq } from "drizzle-orm";
import { Pool } from "pg";
import type Stripe from "stripe";

import {
  getAvailablePrepaidBalanceNanos,
  getPrepaidBalanceNanos,
  lockOrganizationWallet,
  NANOS_PER_CENT,
  readAutoRefillConfig,
  reserveAgentBudget,
  reserveCompileBudget,
  reservePrepaidTopUp,
  saveAutoRefillConfig,
  settleAgentBudget,
  settleCompileReservation,
  settleOutstandingUsage,
  settleUsage,
  startOfCurrentBillingMonth,
  TOP_UP_METADATA_KEY,
} from "./billing/ledger";
import {
  agentCostNanos,
  bytesPerGb,
  freeLimits,
  storageNanosPerGbMonth,
} from "./billing/pricing.ts";
import { accountForStorage } from "./billing/storage";
import {
  assertBillingScope,
  handleStripeCreditEvent,
  runAutoRefillIfDue,
  syncOrganizationSeats,
} from "./billing/stripe";
import { createDb, type Db } from "./db/index";
import {
  creditEntry,
  member,
  organization,
  project,
  projectNode,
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
    let concurrentDb: Db;
    const testUserId = `billing-test-user-${crypto.randomUUID()}`;
    const extraMember1 = `billing-test-m1-${crypto.randomUUID()}`;
    const extraMember2 = `billing-test-m2-${crypto.randomUUID()}`;
    const personalOrgId = `billing-test-personal-${crypto.randomUUID()}`;
    const teamOrgId = `billing-test-org-${crypto.randomUUID()}`;
    const stripeCustomerId = `cus_test_${crypto.randomUUID().slice(0, 8)}`;

    beforeAll(async () => {
      db = await createDb(DATABASE_URL);
      concurrentDb = await createDb(DATABASE_URL);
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
          async update(_id: string, params: Stripe.SubscriptionUpdateParams) {
            updateCalls++;
            stripeQuantity = params.items?.[0]?.quantity ?? stripeQuantity;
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
      };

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
            status: "succeeded" as const,
            amount_received: 2000,
            currency: "usd",
            customer: stripeCustomerId,
            setup_future_usage: "off_session",
            payment_method: "pm_card_visa",
            metadata: { [TOP_UP_METADATA_KEY]: entry.id },
          },
        },
      } as const;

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
            amount_refunded: 500,
            metadata: { [TOP_UP_METADATA_KEY]: entry.id },
          },
        },
      });

      // Second partial refund (cumulative $10) -> only incremental $5 deducted -> net $10
      await handleStripeCreditEvent(db, {
        id: `evt_refund_2_${personalOrgId}`,
        type: "charge.refunded",
        data: {
          object: {
            id: "ch_test_1",
            amount_refunded: 1000,
            metadata: { [TOP_UP_METADATA_KEY]: entry.id },
          },
        },
      });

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
          async create(params: Stripe.PaymentIntentCreateParams) {
            return {
              id: `pi_auto_refill_${crypto.randomUUID().slice(0, 6)}`,
              status: "succeeded" as const,
              amount_received: params.amount,
              currency: "usd",
              customer: params.customer ?? null,
              payment_method: params.payment_method ?? null,
              setup_future_usage: null,
              metadata: {
                [TOP_UP_METADATA_KEY]: String(
                  params.metadata?.[TOP_UP_METADATA_KEY] ?? "",
                ),
              },
            };
          },
        },
      };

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
      });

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

    test("charges usage once after its first settlement fails", async () => {
      const id = `compile:test-${crypto.randomUUID()}`;
      await reserveCompileBudget(db, {
        reservationId: id,
        organizationId: personalOrgId,
        maxDurationMs: 60_000,
      });
      const failing: Db = Object.create(db, {
        transaction: {
          value: () => Promise.reject(new Error("Connection lost")),
        },
      });
      await settleUsage(failing, id, personalOrgId, {
        meter: "compile",
        compileMs: 7000,
        billable: true,
        outcome: "succeeded",
      });
      const hold = () =>
        db
          .select({ state: creditEntry.state, units: creditEntry.units })
          .from(creditEntry)
          .where(eq(creditEntry.id, id));
      expect(await hold()).toMatchObject([{ state: "pending" }]);

      await settleOutstandingUsage(db);
      expect(await hold()).toEqual([{ state: "settled", units: 7n }]);
      await settleOutstandingUsage(db);
      expect(await hold()).toEqual([{ state: "settled", units: 7n }]);
    });

    test("reserves paid storage from the shared wallet and settles only elapsed usage once", async () => {
      const organizationId = crypto.randomUUID();
      await db.insert(organization).values({
        id: organizationId,
        name: "Storage billing test",
        slug: organizationId,
        createdAt: new Date(),
      });
      try {
        const [workspace] = await db
          .insert(project)
          .values({ organizationId, name: "Storage" })
          .returning();
        const [file] = await db
          .insert(projectNode)
          .values({
            projectId: workspace.id,
            name: "main.tex",
            kind: "text",
            objectKey: "billing-test-source",
            sizeBytes: BigInt(freeLimits.storageBytes),
          })
          .returning();
        const increase = new Date("2026-04-01T00:00:00Z");
        const shrink = new Date("2026-04-16T00:00:00Z");
        const renewal = new Date("2026-05-01T00:00:00Z");
        async function changeStorage(delta: bigint, at: Date) {
          return db.transaction(async (tx) => {
            await lockOrganizationWallet(tx, organizationId);
            const result = await accountForStorage(
              tx,
              organizationId,
              delta,
              at,
            );
            if (result.ok && delta) {
              const [current] = await tx
                .select()
                .from(projectNode)
                .where(eq(projectNode.id, file.id));
              await tx
                .update(projectNode)
                .set({ sizeBytes: current.sizeBytes + delta })
                .where(eq(projectNode.id, file.id));
            }
            return result;
          });
        }

        expect((await changeStorage(bytesPerGb, increase)).ok).toBe(false);
        await db.insert(creditEntry).values({
          id: `top-up:${organizationId}`,
          accountId: organizationId,
          kind: "top_up",
          amountNanos: storageNanosPerGbMonth,
        });
        expect((await changeStorage(bytesPerGb, increase)).ok).toBe(true);
        expect(await getAvailablePrepaidBalanceNanos(db, organizationId)).toBe(
          0n,
        );
        expect((await changeStorage(-bytesPerGb, shrink)).ok).toBe(true);
        expect(await getAvailablePrepaidBalanceNanos(db, organizationId)).toBe(
          storageNanosPerGbMonth / 2n,
        );
        const settled = await changeStorage(0n, renewal);
        expect(settled).toEqual({
          ok: true,
          settledNanos: storageNanosPerGbMonth / 2n,
          fullyFunded: true,
        });
        await changeStorage(0n, renewal);
        expect(await getPrepaidBalanceNanos(db, organizationId)).toBe(
          storageNanosPerGbMonth / 2n,
        );
        const entries = await db
          .select()
          .from(creditEntry)
          .where(eq(creditEntry.accountId, organizationId));
        expect(
          entries.filter((entry) => entry.meter === "storage"),
        ).toHaveLength(1);
      } finally {
        await db
          .delete(organization)
          .where(eq(organization.id, organizationId));
      }
    });

    test("records effective AI rates through idempotent settlement", async () => {
      const [workspace] = await db
        .insert(project)
        .values({
          organizationId: personalOrgId,
          name: "Agent pricing",
        })
        .returning();
      const turnId = crypto.randomUUID();
      const rates = {
        inputNanosPerMillion: 420_000_000,
        outputNanosPerMillion: 900_000_000,
      };
      try {
        expect(
          await reserveAgentBudget(db, {
            organizationId: personalOrgId,
            userId: testUserId,
            projectId: workspace.id,
            turnId,
            maximumNanos: agentCostNanos(rates, 5000, 1000),
            rates,
          }),
        ).toBe(true);
        const usage = {
          inputTokens: 1111,
          outputTokens: 20,
          costNanos: agentCostNanos(rates, 1111, 20),
          reported: true,
        };
        expect(usage.costNanos).toBe(484_620n);
        await settleAgentBudget(db, personalOrgId, turnId, usage);
        await settleAgentBudget(db, personalOrgId, turnId, usage);
        const [entry] = await db
          .select()
          .from(creditEntry)
          .where(eq(creditEntry.id, `ai:${turnId}`));
        expect(entry.quotedNanos).toBe(484_620n);
        expect(entry.amountNanos).toBe(0n);
        expect(entry.details).toEqual({
          ...rates,
          inputTokens: 1111,
          outputTokens: 20,
        });
      } finally {
        await db.delete(creditEntry).where(eq(creditEntry.id, `ai:${turnId}`));
        await db.delete(project).where(eq(project.id, workspace.id));
      }
    });

    test("AI and compile reservations cannot spend the same wallet balance", async () => {
      const organizationId = crypto.randomUUID();
      await db.insert(organization).values({
        id: organizationId,
        name: "Wallet concurrency test",
        slug: organizationId,
        createdAt: new Date(),
      });
      try {
        const periodStart = startOfCurrentBillingMonth();
        await db.insert(creditEntry).values([
          {
            id: `top-up:${organizationId}`,
            accountId: organizationId,
            kind: "top_up",
            amountNanos: NANOS_PER_CENT,
          },
          {
            id: `seed-ai:${organizationId}`,
            accountId: organizationId,
            kind: "usage",
            meter: "ai",
            periodStart,
            units: 0n,
            includedUnits: 0n,
            quotedNanos: BigInt(freeLimits.aiNanos),
          },
          {
            id: `seed-compile:${organizationId}`,
            accountId: organizationId,
            kind: "usage",
            meter: "compile",
            periodStart,
            units: BigInt(freeLimits.compileSeconds),
            includedUnits: BigInt(freeLimits.compileSeconds),
            quotedNanos: 0n,
          },
        ]);
        const turnId = crypto.randomUUID();
        const reservationId = `compile:${organizationId}`;
        const [ai, compile] = await Promise.all([
          reserveAgentBudget(db, {
            organizationId,
            userId: testUserId,
            projectId: crypto.randomUUID(),
            turnId,
            maximumNanos: NANOS_PER_CENT,
            rates: {
              inputNanosPerMillion: 420_000_000,
              outputNanosPerMillion: 900_000_000,
            },
          }),
          reserveCompileBudget(concurrentDb, {
            reservationId,
            organizationId,
            maxDurationMs: 360_000,
          }),
        ]);
        expect(Number(ai) + Number(compile.ok)).toBe(1);
        expect(await getAvailablePrepaidBalanceNanos(db, organizationId)).toBe(
          0n,
        );
        if (ai) {
          await settleAgentBudget(db, organizationId, turnId, {
            inputTokens: 0,
            outputTokens: 0,
            costNanos: NANOS_PER_CENT,
            reported: true,
          });
        } else {
          await settleCompileReservation(db, {
            organizationId,
            reservationId,
            compileMs: 360_000,
            outcome: "success",
            billable: true,
          });
        }
        expect(await getPrepaidBalanceNanos(db, organizationId)).toBe(0n);
      } finally {
        await db
          .delete(organization)
          .where(eq(organization.id, organizationId));
      }
    });
  },
);
