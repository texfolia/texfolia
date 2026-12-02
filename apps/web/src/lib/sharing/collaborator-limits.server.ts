import { planLimits, type ProductPlan } from "@texfolia/contracts/plans";
import { projectCollaborator, projectShareGrant } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";

import { collaboratorLimitMessage } from "#/lib/billing/plan-limit-messages";
import type { ProjectTransaction } from "#/lib/projects/access";

export class CollaboratorLimitError extends Error {
  constructor(limit: number, plan: ProductPlan) {
    super(collaboratorLimitMessage(limit, plan));
  }
}

// Call while holding the project's write lock, including when redeeming links.
export async function checkCollaboratorLimit(
  tx: ProjectTransaction,
  {
    projectId,
    plan,
    ownerId,
    userId,
  }: {
    projectId: string;
    plan: ProductPlan;
    ownerId: string | null;
    userId: string;
  },
) {
  const limit = planLimits[plan].collaborators;
  if (limit === null || userId === ownerId) return;
  const people = await tx
    .select({ userId: projectCollaborator.userId })
    .from(projectCollaborator)
    .where(eq(projectCollaborator.projectId, projectId))
    .union(
      tx
        .select({ userId: projectShareGrant.userId })
        .from(projectShareGrant)
        .where(eq(projectShareGrant.projectId, projectId)),
    );
  if (people.some((person) => person.userId === userId)) return;
  if (people.filter((person) => person.userId !== ownerId).length >= limit)
    throw new CollaboratorLimitError(limit, plan);
}
