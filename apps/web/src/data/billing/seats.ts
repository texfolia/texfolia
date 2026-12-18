import { count, eq, inArray } from "drizzle-orm";

import type { Db } from "~/db";
import { member, subscription } from "~/db/schema";
import { entitledStatuses } from "~/lib/billing/subscription-status";

export async function teamSeatCounts(db: Db) {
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
  return { subscriptions, memberCounts };
}

export async function saveSeatCount(
  db: Db,
  subscriptionId: string,
  seats: number,
) {
  await db
    .update(subscription)
    .set({ seats })
    .where(eq(subscription.id, subscriptionId));
}
