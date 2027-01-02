import { APIError } from "better-auth/api";
import { and, count, desc, eq, gt, notInArray, sql } from "drizzle-orm";
import type Stripe from "stripe";

import type { BillingInterval } from "#lib/billing/pricing.ts";
import { RequestError } from "#lib/request-error.ts";
import {
  ENDED_STATUSES,
  getOrganizationPlan,
  isEntitled,
} from "#lib/server/billing/ledger.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { invitation, member, subscription } from "#lib/server/db/schema.ts";

/** An organization's paid plan, even while its payment is overdue. */
async function findPlan(
  db: Db | Transaction,
  stripe: Stripe,
  organizationId: string,
) {
  const [row] = await db
    .select({
      id: subscription.id,
      plan: subscription.plan,
      stripeSubscriptionId: subscription.stripeSubscriptionId,
    })
    .from(subscription)
    .where(
      and(
        eq(subscription.referenceId, organizationId),
        notInArray(subscription.status, ENDED_STATUSES),
      ),
    )
    .orderBy(desc(subscription.periodEnd))
    .limit(1);
  if (!row?.stripeSubscriptionId) return;
  const remote = await stripe.subscriptions.retrieve(row.stripeSubscriptionId);
  return { id: row.id, isTeam: row.plan === "team", remote };
}

const hasEnded = ({ status }: Stripe.Subscription) =>
  ENDED_STATUSES.includes(status);

/**
 * Makes one change at a time to an organization's plan, so that two people who
 * join pay for two seats, and a new interval keeps them. `change` returns the
 * subscription as it then is, which the database copies. Nothing is changed or
 * returned where there is no plan.
 */
function changePlan<T extends { remote: Stripe.Subscription }>(
  db: Db,
  stripe: Stripe,
  organizationId: string,
  change: (
    plan: { isTeam: boolean; remote: Stripe.Subscription },
    tx: Transaction,
  ) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`subscription:${organizationId}`}, 0))`,
    );
    const plan = await findPlan(tx, stripe, organizationId);
    if (!plan) return;
    const changed = hasEnded(plan.remote) ? undefined : await change(plan, tx);
    await tx
      .update(subscription)
      .set(stateOf(changed?.remote ?? plan.remote))
      .where(eq(subscription.id, plan.id));
    return changed;
  });
}

async function countMembers(db: Db | Transaction, organizationId: string) {
  const [row] = await db
    .select({ total: count() })
    .from(member)
    .where(eq(member.organizationId, organizationId));
  return row?.total ?? 0;
}

/**
 * The seats of a Stripe subscription. Its quantity is how many renew. An annual
 * plan that lost members has paid for more, which its metadata counts until the
 * period that they were paid for ends.
 */
function seatsOf(remote: Stripe.Subscription) {
  const [item, ...others] = remote.items.data;
  if (!item || others.length)
    throw new Error(`Subscription ${remote.id} does not have one price.`);
  const renewing = item.quantity ?? 0;
  const { paidSeats, paidSeatsUntil } = remote.metadata;
  const kept =
    paidSeatsUntil === String(item.current_period_end) ? Number(paidSeats) : 0;
  return {
    item,
    isAnnual: item.price.recurring?.interval === "year",
    renewing,
    paid: Math.max(renewing, kept),
  };
}

const isEnding = (remote: Stripe.Subscription) =>
  remote.cancel_at_period_end || remote.cancel_at !== null;

const dateOf = (seconds: number) => new Date(seconds * 1000);
const idOf = (value: string | { id: string }) =>
  typeof value === "string" ? value : value.id;

/**
 * What the database keeps of a Stripe subscription. Webhooks write it too, but
 * can arrive out of order.
 */
function stateOf(remote: Stripe.Subscription) {
  const { item, renewing, paid } = seatsOf(remote);
  return {
    status: remote.status,
    periodStart: dateOf(item.current_period_start),
    periodEnd: dateOf(item.current_period_end),
    cancelAtPeriodEnd: remote.cancel_at_period_end,
    cancelAt: remote.cancel_at === null ? null : dateOf(remote.cancel_at),
    billingInterval: item.price.recurring?.interval,
    stripeScheduleId: remote.schedule && idOf(remote.schedule),
    seats: renewing,
    paidSeats: paid,
  };
}

/** Nobody can take a seat that the organization cannot pay for. */
function assertPaid({ status }: Stripe.Subscription) {
  if (!isEntitled(status))
    throw new RequestError(
      402,
      "The last payment for this plan failed. Update the card in Settings → Billing first.",
    );
}

/** Lets a subscription renew as it is. */
async function releaseSchedule(stripe: Stripe, remote: Stripe.Subscription) {
  if (remote.schedule)
    await stripe.subscriptionSchedules.release(idOf(remote.schedule));
  return { ...remote, schedule: null };
}

/**
 * Has an annual plan renew as a monthly one, for the seats that renew. Without
 * a `monthlyPriceId`, it only corrects the seats of a switch already scheduled.
 */
async function scheduleMonthly(
  stripe: Stripe,
  remote: Stripe.Subscription,
  monthlyPriceId?: string,
): Promise<Stripe.Subscription> {
  const schedule = remote.schedule
    ? await stripe.subscriptionSchedules.retrieve(idOf(remote.schedule))
    : await stripe.subscriptionSchedules.create({
        from_subscription: remote.id,
      });
  const scheduled = { ...remote, schedule: schedule.id };
  const next = schedule.phases.at(-1)?.items[0];
  const price = monthlyPriceId ?? (next && idOf(next.price));
  const { item, renewing: quantity } = seatsOf(remote);
  if (!price || !schedule.current_phase)
    throw new Error(`Schedule ${schedule.id} has no phase to change.`);
  if (next?.quantity === quantity && idOf(next.price) === price)
    return scheduled;

  // Stripe keeps only the settings that each phase repeats.
  const settings = {
    automatic_tax: { enabled: remote.automatic_tax.enabled },
    ...(remote.default_payment_method && {
      default_payment_method: idOf(remote.default_payment_method),
    }),
  };
  try {
    await stripe.subscriptionSchedules.update(schedule.id, {
      end_behavior: "release",
      proration_behavior: "none",
      phases: [
        {
          ...settings,
          items: [{ price: item.price.id, quantity }],
          start_date: schedule.current_phase.start_date,
          end_date: item.current_period_end,
        },
        {
          ...settings,
          items: [{ price, quantity }],
          start_date: item.current_period_end,
          proration_behavior: "none",
        },
      ],
    });
  } catch (cause) {
    // A schedule without the monthly phase would look like a switch.
    if (!remote.schedule) await releaseSchedule(stripe, scheduled);
    throw cause;
  }
  return scheduled;
}

/**
 * Makes an organization pay for a seat for each member, and for `joining`
 * more. A new seat is charged now, or this throws. Seats that are paid for are
 * filled first. It can run again at any time.
 */
export async function syncSeats(
  db: Db,
  stripe: Stripe,
  organizationId: string,
  joining = 0,
) {
  await changePlan(db, stripe, organizationId, async (plan, tx) => {
    let { remote } = plan;
    // Once the plan is monthly, its schedule has nothing left to do.
    if (!seatsOf(remote).isAnnual)
      remote = await releaseSchedule(stripe, remote);
    if (!plan.isTeam) return { remote };
    if (joining) assertPaid(remote);
    if (!isEntitled(remote.status)) return { remote };

    const members = await countMembers(tx, organizationId);
    const needed = Math.max(1, members + joining);
    const { item, isAnnual, renewing, paid } = seatsOf(remote);
    const setQuantity = async (
      quantity: number,
      params: Stripe.SubscriptionUpdateParams,
    ) => {
      remote = await stripe.subscriptions.update(remote.id, {
        items: [{ id: item.id, quantity }],
        ...params,
      });
    };

    if (needed < renewing) {
      await setQuantity(
        needed,
        isAnnual
          ? {
              proration_behavior: "none",
              metadata: {
                paidSeats: paid,
                paidSeatsUntil: item.current_period_end,
              },
            }
          : { proration_behavior: "create_prorations" },
      );
    } else {
      const refilled = Math.min(needed, paid);
      if (refilled > renewing)
        await setQuantity(refilled, { proration_behavior: "none" });
      if (needed > paid)
        await setQuantity(needed, {
          proration_behavior: "always_invoice",
          payment_behavior: "error_if_incomplete",
        });
    }
    if (remote.schedule) remote = await scheduleMonthly(stripe, remote);
    return { remote };
  });
}

/**
 * Changes how often an organization pays. Annual starts and is charged now,
 * less what is left of the month. Monthly starts when the year ends, and
 * choosing annual again before then keeps it. Returns the address of an
 * invoice to pay, if the change waits for that.
 */
export async function setBillingInterval(
  db: Db,
  stripe: Stripe,
  organizationId: string,
  interval: BillingInterval,
  priceId: string,
): Promise<{ payUrl?: string }> {
  const changed = await changePlan(
    db,
    stripe,
    organizationId,
    async ({ remote }) => {
      assertPaid(remote);
      if (isEnding(remote))
        throw new RequestError(
          409,
          "This plan is cancelled. Resume it before you change how it is billed.",
        );
      const { item, isAnnual, renewing } = seatsOf(remote);
      if (interval === "month")
        return {
          remote: isAnnual
            ? await scheduleMonthly(stripe, remote, priceId)
            : remote,
        };
      const current = await releaseSchedule(stripe, remote);
      if (isAnnual) return { remote: current };

      const updated = await stripe.subscriptions.update(remote.id, {
        items: [{ id: item.id, price: priceId, quantity: renewing }],
        billing_cycle_anchor: { type: "now" },
        proration_behavior: "always_invoice",
        // The bank may ask to confirm the payment, which the invoice's page does.
        payment_behavior: "pending_if_incomplete",
        expand: ["latest_invoice"],
      });
      if (!updated.pending_update) return { remote: updated };
      const invoice = updated.latest_invoice;
      const url = typeof invoice === "object" && invoice?.hosted_invoice_url;
      if (url) return { remote: updated, payUrl: url };
      throw new RequestError(
        402,
        "The payment failed. Update your card, then try again.",
      );
    },
  );
  if (!changed) throw noPlan();
  return changed.payUrl ? { payUrl: changed.payUrl } : {};
}

const noPlan = () => new RequestError(409, "There is no paid plan to change.");

/** What moving from monthly to annual charges now, with tax, in cents. */
export async function previewAnnual(
  db: Db,
  stripe: Stripe,
  organizationId: string,
  annualPriceId: string,
) {
  const plan = await findPlan(db, stripe, organizationId);
  if (!plan || hasEnded(plan.remote)) throw noPlan();
  assertPaid(plan.remote);
  const { item, renewing } = seatsOf(plan.remote);
  const invoice = await stripe.invoices.createPreview({
    subscription: plan.remote.id,
    automatic_tax: { enabled: plan.remote.automatic_tax.enabled },
    subscription_details: {
      items: [{ id: item.id, price: annualPriceId, quantity: renewing }],
      billing_cycle_anchor: { type: "now" },
      proration_behavior: "always_invoice",
    },
  });
  return invoice.amount_due;
}

const isUnpaid = (cause: unknown) =>
  cause instanceof RequestError
    ? cause.status === 402
    : cause instanceof Error &&
      "statusCode" in cause &&
      cause.statusCode === 402;

/** Pays for the seat of someone who is about to join, or refuses them. */
export async function paySeatToJoin(
  db: Db,
  stripe: Stripe,
  organization: { id: string; name: string },
) {
  try {
    await syncSeats(db, stripe, organization.id, 1);
  } catch (cause) {
    if (!isUnpaid(cause)) throw cause;
    throw new APIError("PAYMENT_REQUIRED", {
      message: `${organization.name} could not pay for your seat. Ask its owner or an admin to update the card in Settings → Billing, then accept again.`,
    });
  }
}

/** Refuses members and teams to an organization without the Team plan. */
export async function assertTeamPlan(db: Db, organizationId: string) {
  const { id } = await getOrganizationPlan(db, organizationId);
  if (id !== "team")
    throw new APIError("PAYMENT_REQUIRED", {
      message:
        "Members and teams need the Team plan. Choose it in Settings → Billing.",
    });
}

const isProration = ({ parent }: Stripe.InvoiceLineItem) =>
  parent?.invoice_item_details?.proration ??
  parent?.subscription_item_details?.proration ??
  false;

/** What an invoice charges for the change it previews, with tax, in cents. */
function proratedCents({ lines }: Stripe.Invoice) {
  let total = 0;
  for (const line of lines.data) {
    if (!isProration(line)) continue;
    total += line.amount;
    for (const { amount, tax_behavior } of line.taxes ?? [])
      if (tax_behavior === "exclusive") total += amount;
  }
  return Math.max(0, total);
}

/**
 * What one more invitation costs an organization if it is accepted now.
 * Nothing is due where a seat is paid for and no other invitation can take it.
 * Undefined where members are not charged for.
 */
export async function previewSeat(
  db: Db,
  stripe: Stripe,
  organizationId: string,
) {
  const plan = await findPlan(db, stripe, organizationId);
  if (!plan?.isTeam || hasEnded(plan.remote)) return;
  const { remote } = plan;
  assertPaid(remote);

  const members = await countMembers(db, organizationId);
  const [invited] = await db
    .select({ total: count() })
    .from(invitation)
    .where(
      and(
        eq(invitation.organizationId, organizationId),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, new Date()),
      ),
    );
  const { item, renewing, paid } = seatsOf(remote);
  const period = {
    periodEnd: dateOf(item.current_period_end).toISOString(),
    isEnding: isEnding(remote),
  };
  if (members + (invited?.total ?? 0) < paid) return { dueCents: 0, ...period };

  const invoice = await stripe.invoices.createPreview({
    subscription: remote.id,
    automatic_tax: { enabled: remote.automatic_tax.enabled },
    subscription_details: {
      items: [{ id: item.id, quantity: renewing + 1 }],
      proration_behavior: "always_invoice",
    },
  });
  return { dueCents: proratedCents(invoice), ...period };
}
