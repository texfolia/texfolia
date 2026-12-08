import type { Db } from "@texfolia/db";
import { member, subscription as subscriptionTable } from "@texfolia/db/schema";
import { count, eq, inArray } from "drizzle-orm";
import type Stripe from "stripe";

import { entitledStatuses } from "./subscription-status";

type Logger = Pick<Console, "warn" | "error">;

export type SeatReconciliation = {
  organizationId: string;
  stripeSubscriptionId: string;
  members: number;
  /** The Stripe seat quantity before the repair. */
  stripeQuantity: number | null;
  /** The stored `subscription.seats` before the repair. */
  storedSeats: number | null;
  outcome: "in_sync" | "repaired" | "skipped" | "failed";
};

/**
 * Brings every current Team subscription's seats back in line with
 * organization membership, after a seat sync that failed or never ran. Uses
 * the same rule as Better Auth's seat hooks: the Team price's quantity is the
 * member count, with prorations. Stripe is repaired first, then the stored
 * `subscription.seats`. Customers cannot change quantity in the portal, so any
 * difference is drift.
 *
 * Throws after checking every subscription when any repair failed, so the
 * scheduled run reports it.
 */
export async function reconcileTeamSeats({
  db,
  stripe,
  teamPriceId,
  logger = console,
}: {
  db: Db;
  stripe: Pick<Stripe, "subscriptions">;
  teamPriceId: string;
  logger?: Logger;
}) {
  const subscriptions = await db.query.subscription.findMany({
    columns: {
      id: true,
      referenceId: true,
      stripeSubscriptionId: true,
      seats: true,
    },
    where: {
      plan: "team",
      status: { in: [...entitledStatuses] },
      stripeSubscriptionId: { isNotNull: true },
    },
  });
  // Every organization's member count in one query, not one per subscription.
  const memberCounts = new Map(
    subscriptions.length
      ? (
          await db
            .select({ organizationId: member.organizationId, count: count() })
            .from(member)
            .where(
              inArray(
                member.organizationId,
                subscriptions.map((row) => row.referenceId),
              ),
            )
            .groupBy(member.organizationId)
        ).map((row) => [row.organizationId, row.count])
      : [],
  );
  const results: SeatReconciliation[] = [];
  for (const row of subscriptions) {
    const stripeSubscriptionId = row.stripeSubscriptionId!;
    const result: SeatReconciliation = {
      organizationId: row.referenceId,
      stripeSubscriptionId,
      members: 0,
      stripeQuantity: null,
      storedSeats: row.seats,
      outcome: "in_sync",
    };
    results.push(result);
    try {
      result.members = memberCounts.get(row.referenceId) ?? 0;
      const remote = await stripe.subscriptions.retrieve(stripeSubscriptionId);
      // A webhook updates the row when Stripe ends or pauses the subscription.
      if (!(entitledStatuses as readonly string[]).includes(remote.status)) {
        result.outcome = "skipped";
        continue;
      }
      const item = remote.items.data.find((i) => i.price.id === teamPriceId);
      // Adding an item could bill seats twice, for example after the Team
      // price was rotated, so a person must look.
      if (!item)
        throw new Error("The subscription has no item on the Team price");
      result.stripeQuantity = item.quantity ?? null;
      const stripeDrift = result.stripeQuantity !== result.members;
      const storedDrift = row.seats !== result.members;
      if (!stripeDrift && !storedDrift) continue;
      const { outcome: _, ...drift } = result;
      logger.warn("Team seats drifted from membership; repairing", drift);
      if (stripeDrift) {
        const updated = await stripe.subscriptions.update(remote.id, {
          items: [{ id: item.id, quantity: result.members }],
          proration_behavior: "create_prorations",
        });
        const quantity = updated.items.data.find(
          (i) => i.price.id === teamPriceId,
        )?.quantity;
        if (quantity !== result.members)
          throw new Error(
            `Stripe kept ${quantity ?? "no"} seats after the repair`,
          );
      }
      await db
        .update(subscriptionTable)
        .set({ seats: result.members })
        .where(eq(subscriptionTable.id, row.id));
      result.outcome = "repaired";
    } catch (error) {
      result.outcome = "failed";
      logger.error("Team seats could not be reconciled", {
        ...result,
        error,
      });
    }
  }
  const failed = results.filter((r) => r.outcome === "failed");
  if (failed.length)
    throw new Error(
      `Team seats stayed out of sync for ${failed.length} of ${results.length} subscriptions: ${failed.map((r) => r.organizationId).join(", ")}`,
    );
  return results;
}
