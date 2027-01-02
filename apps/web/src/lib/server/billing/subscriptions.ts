import { APIError } from "better-auth/api";
import { and, count, desc, eq, gt, notInArray, sql } from "drizzle-orm";
import type Stripe from "stripe";

import { RequestError } from "#lib/request-error.ts";
import { ENDED_STATUSES, isEntitled } from "#lib/server/billing/ledger.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { invitation, member, subscription } from "#lib/server/db/schema.ts";

/** An organization's Team subscription, even while its payment is overdue. */
async function findTeamSubscription(
  db: Db | Transaction,
  organizationId: string,
) {
  const [row] = await db
    .select({
      id: subscription.id,
      stripeSubscriptionId: subscription.stripeSubscriptionId,
    })
    .from(subscription)
    .where(
      and(
        eq(subscription.referenceId, organizationId),
        eq(subscription.plan, "team"),
        notInArray(subscription.status, ENDED_STATUSES),
      ),
    )
    .orderBy(desc(subscription.periodEnd))
    .limit(1);
  const { id, stripeSubscriptionId } = row ?? {};
  return id && stripeSubscriptionId ? { id, stripeSubscriptionId } : undefined;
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
  await db.transaction(async (tx) => {
    // One change at a time, so that two people who join pay for two seats.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`seats:${organizationId}`}, 0))`,
    );
    const team = await findTeamSubscription(tx, organizationId);
    if (!team) return;
    let remote = await stripe.subscriptions.retrieve(team.stripeSubscriptionId);
    const save = () =>
      tx
        .update(subscription)
        .set(stateOf(remote))
        .where(eq(subscription.id, team.id));
    if (!isEntitled(remote.status)) {
      if (joining && !ENDED_STATUSES.includes(remote.status))
        assertPaid(remote);
      await save();
      return;
    }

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

    await save();
  });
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
  const team = await findTeamSubscription(db, organizationId);
  if (!team) return;
  const remote = await stripe.subscriptions.retrieve(team.stripeSubscriptionId);
  if (ENDED_STATUSES.includes(remote.status)) return;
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
