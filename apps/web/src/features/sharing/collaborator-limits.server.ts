import { eq } from "drizzle-orm";

import { projectCollaborator, projectShareGrant } from "#/db/schema";
import { collaboratorLimitMessage } from "#/features/billing/plan-limit-messages";
import { planLimits, type ProductPlan } from "#/features/billing/plans";
import type { ProjectTransaction } from "#/features/projects/access";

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
