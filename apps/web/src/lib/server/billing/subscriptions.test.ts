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
import { assertNoPlan } from "./stripe";
import {
  assertTeamPlan,
  paySeatToJoin,
  previewSeat,
  setBillingInterval,
  syncSeats,
} from "./subscriptions";

const lengths = { month: 30 * 24 * 60 * 60, year: 365 * 24 * 60 * 60 };

type Interval = "month" | "year";
type Phase = {
  start_date: number;
  end_date?: number;
  items: { price: string; quantity: number }[];
};

/** A Stripe account with one subscription. It counts seats, not cents. */
class FakeStripe {
  payment: "succeeds" | "is declined" | "needs the customer" = "succeeds";
  charged: [seats: number, interval: Interval][] = [];
  credited: number[] = [];
  schedule?: { id: string; phases: Phase[] };
  remote;

  constructor(interval: Interval, quantity: number) {
    const now = Math.floor(Date.now() / 1000);
    this.remote = {
      id: `sub_${crypto.randomUUID()}`,
      status: "active",
      cancel_at_period_end: false,
      cancel_at: null,
      schedule: null as string | null,
      pending_update: null as object | null,
      latest_invoice: { hosted_invoice_url: "https://invoice.stripe.com/1" },
      automatic_tax: { enabled: true },
      default_payment_method: "pm_card",
      metadata: {} as Record<string, string>,
      items: {
        data: [
          {
            id: "si_team",
            quantity,
            price: { id: `price_${interval}`, recurring: { interval } },
            current_period_start: now,
            current_period_end: now + lengths[interval],
          },
        ],
      },
    };
  }

  get item() {
    return this.remote.items.data[0]!;
  }

  #setPrice(id: string) {
    const interval = id === "price_year" ? "year" : "month";
    this.item.price = { id, recurring: { interval } };
  }

  /** Starts the next period, which bills every seat that renews. */
  renew() {
    const start = this.item.current_period_end;
    const next = this.schedule?.phases.find(
      ({ start_date }) => start_date === start,
    )?.items[0];
    if (next) {
      this.#setPrice(next.price);
      this.item.quantity = next.quantity;
    }
    const { interval } = this.item.price.recurring;
    this.item.current_period_start = start;
    this.item.current_period_end = start + lengths[interval];
    this.charged.push([this.item.quantity, interval]);
  }

  #update(params: Stripe.SubscriptionUpdateParams) {
    const change = params.items![0]!;
    const quantity = change.quantity ?? this.item.quantity;
    const added = quantity - this.item.quantity;
    if (params.proration_behavior === "always_invoice") {
      if (this.payment !== "succeeds") {
        if (params.payment_behavior === "pending_if_incomplete")
          return structuredClone({ ...this.remote, pending_update: {} });
        throw Object.assign(new Error("Your card was declined."), {
          statusCode: 402,
        });
      }
      if (!change.price)
        this.charged.push([added, this.item.price.recurring.interval]);
    }
    if (params.proration_behavior === "create_prorations")
      this.credited.push(-added);
    this.item.quantity = quantity;
    if (change.price) {
      this.credited.push(quantity);
      this.#setPrice(change.price);
      // Without this, Stripe may keep the day that the month ends.
      if (params.billing_cycle_anchor?.type === "now") {
        const { interval } = this.item.price.recurring;
        const now = this.item.current_period_start + 60;
        this.item.current_period_start = now;
        this.item.current_period_end = now + lengths[interval];
        this.charged.push([quantity, interval]);
      }
    }
    for (const [key, value] of Object.entries(params.metadata || {}))
      this.remote.metadata[key] = String(value);
    return structuredClone(this.remote);
  }

  client = {
    subscriptions: {
      retrieve: async () => structuredClone(this.remote),
      update: async (_id: string, params: Stripe.SubscriptionUpdateParams) => {
        // Long enough for another request to read the quantity meanwhile.
        await Bun.sleep(20);
        return this.#update(params);
      },
    },
    subscriptionSchedules: {
      create: async () => {
        const { current_period_start, current_period_end, quantity, price } =
          this.item;
        this.remote.schedule = "sub_sched";
        this.schedule = {
          id: "sub_sched",
          phases: [
            {
              start_date: current_period_start,
              end_date: current_period_end,
              items: [{ price: price.id, quantity }],
            },
          ],
        };
        return this.#schedule();
      },
      retrieve: async () => this.#schedule(),
      update: async (_id: string, { phases }: { phases: Phase[] }) => {
        this.schedule!.phases = phases;
      },
      release: async () => {
        this.remote.schedule = null;
        this.schedule = undefined;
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

  #schedule() {
    const { phases } = this.schedule!;
    return structuredClone({ ...this.schedule, current_phase: phases[0] });
  }
}

describe.skipIf(!runDbTests)("Team subscriptions", () => {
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

  async function subscribe(interval: Interval, seats: number) {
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
      expect(stripe.charged).toEqual([[1, interval]]);
      // Accepting again after a failure does not pay twice.
      await pay(stripe);
      await join();
      await sync(stripe);
      expect(stripe.charged).toEqual([[1, interval]]);
      expect(await seats()).toEqual({ renewing: 3, paid: 3 });
    });

  test("members and teams need a paid Team plan", async () => {
    const check = () => assertTeamPlan(db, organizationId);
    const refused = { status: "PAYMENT_REQUIRED" };
    const change = (values: { plan?: string; status?: string }) =>
      db
        .update(subscription)
        .set(values)
        .where(eq(subscription.referenceId, organizationId));
    await expect(check()).rejects.toMatchObject(refused);
    await subscribe("month", 1);
    await check();
    await change({ status: "past_due" });
    await expect(check()).rejects.toMatchObject(refused);
    await change({ status: "active", plan: "pro" });
    await expect(check()).rejects.toMatchObject(refused);
  });

  test("a declined card refuses the new member and changes nothing", async () => {
    const stripe = await subscribe("year", 2);
    stripe.payment = "is declined";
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
    expect(stripe.charged).toEqual([[3, "year"]]);
    expect(await seats()).toEqual({ renewing: 3, paid: 3 });
  });

  test("only the seats beyond those already paid for are charged", async () => {
    const stripe = await subscribe("year", 3);
    await leave();
    await sync(stripe);
    await join();
    await join();
    await sync(stripe);
    expect(stripe.charged).toEqual([[1, "year"]]);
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
    expect(stripe.charged).toEqual([[1, "month"]]);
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

  const choose = ({ client }: FakeStripe, interval: Interval) =>
    setBillingInterval(
      db,
      client,
      organizationId,
      interval,
      `price_${interval}`,
    );
  const period = async () => {
    const [row] = await db
      .select({
        interval: subscription.billingInterval,
        end: subscription.periodEnd,
        schedule: subscription.stripeScheduleId,
      })
      .from(subscription)
      .where(eq(subscription.referenceId, organizationId));
    return row;
  };

  test("annual starts now and credits the month", async () => {
    const stripe = await subscribe("month", 3);
    expect(await choose(stripe, "year")).toEqual({});
    expect(stripe.charged).toEqual([[3, "year"]]);
    expect(stripe.credited).toEqual([3]);
    expect(await period()).toEqual({
      interval: "year",
      end: new Date(stripe.item.current_period_end * 1000),
      schedule: null,
    });
    await choose(stripe, "year");
    expect(stripe.charged).toHaveLength(1);
  });

  test("a payment that the customer has to confirm leaves the plan monthly until then", async () => {
    const stripe = await subscribe("month", 1);
    stripe.payment = "needs the customer";
    expect(await choose(stripe, "year")).toEqual({
      payUrl: "https://invoice.stripe.com/1",
    });
    expect(stripe.charged).toEqual([]);
    expect((await period())?.interval).not.toBe("year");
  });

  test("monthly starts when the year ends, with the seats of that day", async () => {
    const stripe = await subscribe("year", 3);
    await choose(stripe, "month");
    expect((await period())?.schedule).toBe("sub_sched");
    expect(stripe.charged).toEqual([]);

    await leave();
    await sync(stripe);
    expect(await seats()).toEqual({ renewing: 2, paid: 3 });

    stripe.renew();
    await sync(stripe);
    expect(stripe.charged).toEqual([[2, "month"]]);
    expect(stripe.credited).toEqual([]);
    expect(await seats()).toEqual({ renewing: 2, paid: 2 });
    expect((await period())?.schedule).toBeNull();
  });

  test("a switch to monthly that fails halfway leaves the plan annual", async () => {
    const stripe = await subscribe("year", 2);
    stripe.client.subscriptionSchedules.update = () =>
      Promise.reject(new Error("Stripe is down."));
    await expect(choose(stripe, "month")).rejects.toThrow("Stripe is down.");
    expect(stripe.remote.schedule).toBeNull();
  });

  test("choosing annual again keeps it", async () => {
    const stripe = await subscribe("year", 2);
    await choose(stripe, "month");
    await choose(stripe, "year");
    expect((await period())?.schedule).toBeNull();
    stripe.renew();
    expect(stripe.charged).toEqual([[2, "year"]]);
  });

  test("a cancelled plan has to be resumed before its interval changes", async () => {
    const stripe = await subscribe("month", 1);
    stripe.remote.cancel_at_period_end = true;
    await expect(choose(stripe, "year")).rejects.toMatchObject({ status: 409 });
    expect(stripe.charged).toEqual([]);
  });

  test("only one checkout can be open, and none where there is a plan", async () => {
    await db
      .update(organization)
      .set({ stripeCustomerId: organizationId })
      .where(eq(organization.id, organizationId));
    const plans = [{ status: "canceled" }];
    const expired: string[] = [];
    const stripe = {
      subscriptions: { list: async () => ({ data: plans }) },
      checkout: {
        sessions: {
          list: async () => ({
            data: [
              { id: "plan", mode: "subscription" },
              { id: "credit", mode: "payment" },
            ],
          }),
          expire: async (id: string) => expired.push(id),
        },
      },
    } as unknown as Stripe;
    await assertNoPlan(db, stripe, organizationId);
    expect(expired).toEqual(["plan"]);

    plans.push({ status: "past_due" });
    await expect(
      assertNoPlan(db, stripe, organizationId),
    ).rejects.toMatchObject({ status: 409 });
  });
});
