import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { eq, inArray } from "drizzle-orm";
import Stripe from "stripe";

import { includedUsage } from "#lib/billing/pricing.ts";

import { createDb, type Db } from "../db/index";
import {
  invitation,
  member,
  organization,
  subscription,
  user,
} from "../db/schema";
import { DATABASE_URL, runDbTests } from "../db/testing";
import { getOrganizationPlan } from "./ledger";
import { paySeatToJoin, previewSeat, syncSeats } from "./subscriptions";

const year = 365 * 24 * 60 * 60;
const month = 30 * 24 * 60 * 60;

/** A Stripe account with one subscription. It counts seats, not cents. */
class FakeStripe {
  declines = false;
  charged: number[] = [];
  credited: number[] = [];
  remote;

  constructor(interval: "month" | "year", quantity: number) {
    const now = Math.floor(Date.now() / 1000);
    this.remote = {
      id: `sub_${crypto.randomUUID()}`,
      status: "active",
      cancel_at_period_end: false,
      cancel_at: null,
      schedule: null,
      automatic_tax: { enabled: true },
      metadata: {} as Record<string, string>,
      items: {
        data: [
          {
            id: "si_team",
            quantity,
            price: { id: `price_${interval}`, recurring: { interval } },
            current_period_start: now,
            current_period_end: now + (interval === "year" ? year : month),
          },
        ],
      },
    };
  }

  get item() {
    return this.remote.items.data[0]!;
  }

  /** Starts the next period, which bills every seat that renews. */
  renew() {
    const { current_period_start: start, current_period_end: end } = this.item;
    this.item.current_period_start = end;
    this.item.current_period_end = end + (end - start);
    this.charged.push(this.item.quantity);
  }

  client = {
    subscriptions: {
      retrieve: async () => structuredClone(this.remote),
      update: async (_id: string, params: Stripe.SubscriptionUpdateParams) => {
        // Long enough for another request to read the quantity meanwhile.
        await Bun.sleep(20);
        const quantity = params.items?.[0]?.quantity ?? this.item.quantity;
        const added = quantity - this.item.quantity;
        if (params.proration_behavior === "always_invoice") {
          if (this.declines)
            throw Object.assign(new Error("Your card was declined."), {
              statusCode: 402,
            });
          this.charged.push(added);
        }
        if (params.proration_behavior === "create_prorations")
          this.credited.push(-added);
        this.item.quantity = quantity;
        for (const [key, value] of Object.entries(params.metadata || {}))
          this.remote.metadata[key] = String(value);
        return structuredClone(this.remote);
      },
    },
    invoices: {
      createPreview: async ({
        subscription_details: details,
      }: Stripe.InvoiceCreatePreviewParams) => {
        const added = details!.items![0]!.quantity! - this.item.quantity;
        const taxes = (amount: number) => [
          { amount, tax_behavior: "exclusive" },
        ];
        const proration = { invoice_item_details: { proration: true } };
        return {
          lines: {
            data: [
              { amount: added * 1000, parent: proration, taxes: taxes(130) },
              { amount: 9999, parent: null, taxes: taxes(1300) },
            ],
          },
        };
      },
    },
  } as unknown as Stripe;
}

describe.skipIf(!runDbTests)("Team seats", () => {
  let db: Db;
  let organizationId: string;
  const people: string[] = [];

  async function join() {
    const id = crypto.randomUUID();
    people.push(id);
    await db.insert(user).values({
      id,
      name: "Member",
      email: `${id}@example.com`,
    });
    await db.insert(member).values({
      id,
      organizationId,
      userId: id,
      createdAt: new Date(),
    });
  }
  async function leave() {
    const id = people.pop()!;
    await db.delete(user).where(eq(user.id, id));
  }

  async function subscribe(interval: "month" | "year", seats: number) {
    for (let i = 0; i < seats; i++) await join();
    const stripe = new FakeStripe(interval, seats);
    await db.insert(subscription).values({
      id: crypto.randomUUID(),
      plan: "team",
      referenceId: organizationId,
      stripeSubscriptionId: stripe.remote.id,
      status: "active",
      seats,
    });
    return stripe;
  }
  const sync = ({ client }: FakeStripe) =>
    syncSeats(db, client, organizationId);
  const pay = ({ client }: FakeStripe) =>
    paySeatToJoin(db, client, { id: organizationId, name: "Lab" });
  async function seats() {
    const [row] = await db
      .select({
        renewing: subscription.seats,
        paid: subscription.paidSeats,
      })
      .from(subscription)
      .where(eq(subscription.referenceId, organizationId));
    return row;
  }

  beforeEach(async () => {
    db = await createDb(DATABASE_URL);
    organizationId = crypto.randomUUID();
    await db.insert(organization).values({
      id: organizationId,
      name: "Lab",
      slug: organizationId,
      createdAt: new Date(),
    });
  });
  afterEach(async () => {
    await db
      .delete(subscription)
      .where(eq(subscription.referenceId, organizationId));
    await db.delete(organization).where(eq(organization.id, organizationId));
    await db.delete(user).where(inArray(user.id, people.splice(0)));
    await db.$client.end();
  });

  for (const interval of ["month", "year"] as const)
    test(`a new member pays for a seat once, before joining (${interval})`, async () => {
      const stripe = await subscribe(interval, 2);
      await pay(stripe);
      expect(stripe.charged).toEqual([1]);
      // Accepting again after a failure does not pay twice.
      await pay(stripe);
      await join();
      await sync(stripe);
      expect(stripe.charged).toEqual([1]);
      expect(await seats()).toEqual({ renewing: 3, paid: 3 });
    });

  test("a declined card refuses the new member and changes nothing", async () => {
    const stripe = await subscribe("year", 2);
    stripe.declines = true;
    await expect(pay(stripe)).rejects.toMatchObject({
      status: "PAYMENT_REQUIRED",
    });
    expect(stripe.item.quantity).toBe(2);
    expect(stripe.charged).toEqual([]);
  });

  test("an annual seat stays paid until renewal, and someone else can take it", async () => {
    const stripe = await subscribe("year", 4);
    await leave();
    await sync(stripe);
    await leave();
    await sync(stripe);
    expect(stripe.credited).toEqual([]);
    expect(await seats()).toEqual({ renewing: 2, paid: 4 });
    const { included } = await getOrganizationPlan(db, organizationId);
    expect(included).toEqual(includedUsage("team", 4));

    await pay(stripe);
    await join();
    await sync(stripe);
    expect(stripe.charged).toEqual([]);
    expect(await seats()).toEqual({ renewing: 3, paid: 4 });

    stripe.renew();
    await sync(stripe);
    expect(stripe.charged).toEqual([3]);
    expect(await seats()).toEqual({ renewing: 3, paid: 3 });
  });

  test("only the seats beyond those already paid for are charged", async () => {
    const stripe = await subscribe("year", 3);
    await leave();
    await sync(stripe);
    await join();
    await join();
    await sync(stripe);
    expect(stripe.charged).toEqual([1]);
    expect(await seats()).toEqual({ renewing: 4, paid: 4 });
  });

  test("counting the seats twice at once charges once", async () => {
    const stripe = await subscribe("month", 1);
    await join();
    const other = await createDb(DATABASE_URL);
    try {
      await other.execute("select 1");
      await Promise.all(
        [db, other].map((db) => syncSeats(db, stripe.client, organizationId)),
      );
    } finally {
      await other.$client.end();
    }
    expect(stripe.charged).toEqual([1]);
  });

  test("a monthly seat is credited when its member leaves", async () => {
    const stripe = await subscribe("month", 3);
    await leave();
    await sync(stripe);
    expect(stripe.credited).toEqual([1]);
    expect(await seats()).toEqual({ renewing: 2, paid: 2 });
  });

  test("an invitation shows its seat's price with tax, or that a paid seat is open", async () => {
    const stripe = await subscribe("year", 2);
    const due = async () =>
      (await previewSeat(db, stripe.client, organizationId))?.dueCents;
    expect(await due()).toBe(1130);

    await leave();
    await sync(stripe);
    expect(await due()).toBe(0);

    // The open seat is for whoever was invited first.
    await db.insert(invitation).values({
      id: crypto.randomUUID(),
      organizationId,
      email: "invited@example.com",
      expiresAt: new Date(Date.now() + 60_000),
      inviterId: people[0]!,
    });
    expect(await due()).toBe(1130);
  });

  test("nobody is invited or joins while the plan's payment is overdue", async () => {
    const stripe = await subscribe("month", 1);
    stripe.remote.status = "past_due";
    await expect(pay(stripe)).rejects.toMatchObject({
      status: "PAYMENT_REQUIRED",
    });
    await expect(
      previewSeat(db, stripe.client, organizationId),
    ).rejects.toMatchObject({ status: 402 });
    expect(stripe.charged).toEqual([]);
  });

  test("a payment that an old webhook reported as failed is corrected", async () => {
    const stripe = await subscribe("month", 1);
    await db
      .update(subscription)
      .set({ status: "past_due" })
      .where(eq(subscription.referenceId, organizationId));
    await sync(stripe);
    expect((await getOrganizationPlan(db, organizationId)).id).toBe("team");
  });

  test("members are free without a Team plan", async () => {
    const stripe = await subscribe("month", 1);
    await db
      .delete(subscription)
      .where(eq(subscription.referenceId, organizationId));
    await pay(stripe);
    expect(stripe.charged).toEqual([]);
    expect(
      await previewSeat(db, stripe.client, organizationId),
    ).toBeUndefined();
  });
});
