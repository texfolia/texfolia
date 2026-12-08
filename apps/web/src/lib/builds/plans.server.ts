import type { Db } from "@texfolia/db";
import { member } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";

import { mapLimit } from "#/lib/map-limit";

/**
 * Makes compiles read the plan again after it may have changed: for a user,
 * or for every member of an organization. Each user's compile usage keeps it
 * for a few minutes otherwise.
 */
export async function forgetCompilePlans(db: Db, referenceId: string) {
  try {
    const usage = (await import("cloudflare:workers")).env?.COMPILE_USAGE;
    if (!usage) return;
    const members = await db
      .select({ userId: member.userId })
      .from(member)
      .where(eq(member.organizationId, referenceId));
    const userIds = members.length
      ? members.map((row) => row.userId)
      : [referenceId];
    await mapLimit(userIds, 10, (userId) =>
      usage.getByName(userId).forgetPlan(),
    );
  } catch (error) {
    // The cached plan expires by itself.
    console.error("Failed to forget compile plans", { referenceId, error });
  }
}
