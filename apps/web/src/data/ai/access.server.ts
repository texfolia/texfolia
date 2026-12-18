import { sql } from "drizzle-orm";
import * as v from "valibot";

import type { AiPayer } from "~/data/billing/entitlements";
import {
  agentOffMessage,
  getOrganizationAiMember,
  getOrganizationAiSettings,
  organizationAllowsModel,
} from "~/data/billing/metering";
import type { Db } from "~/db";
import { aiThread, aiTurn } from "~/db/schema";
import { AiError, type AiModel } from "~/lib/ai/schema";

import { runningTurn, threadVisible } from "./threads.server";

/**
 * What an organization lets this member do when it pays: whether the agent
 * is on for them, and which of the models on offer they may use.
 */
export async function organizationAiPolicy(
  db: Db,
  payer: Pick<AiPayer, "organizationId">,
  userId: string,
  models: AiModel[],
) {
  if (!payer.organizationId)
    return {
      disabledReason: null,
      models,
      catalog: models,
      organization: null,
    };
  const [settings, member, organization] = await Promise.all([
    getOrganizationAiSettings(db, payer.organizationId),
    getOrganizationAiMember(db, payer.organizationId, userId),
    db.query.organization.findFirst({
      columns: { name: true },
      where: { id: payer.organizationId },
    }),
  ]);
  return {
    disabledReason: member.agentEnabled ? null : agentOffMessage,
    models: models.filter((model) =>
      organizationAllowsModel(settings.allowedModels, model.id),
    ),
    catalog: models,
    organization: {
      name: organization?.name ?? "Your organization",
      privateChatTitlesVisible: settings.privateChatTitlesVisible,
    },
  };
}

export async function requireStreamAccess(
  db: Db,
  projectId: string,
  userId: string,
  threadId: string,
) {
  if (!v.safeParse(v.pipe(v.string(), v.uuid()), threadId).success)
    throw new AiError("Chat not found.", 404);
  const [thread] = await db
    .select({ id: aiThread.id })
    .from(aiThread)
    .where(threadVisible(projectId, userId, threadId));
  if (!thread) throw new AiError("Chat not found.", 404);
}

export async function requireCancelAccess(
  db: Db,
  projectId: string,
  userId: string,
  threadId: string,
  canWrite: boolean,
) {
  if (!v.safeParse(v.pipe(v.string(), v.uuid()), threadId).success)
    throw new AiError("Chat not found.", 404);
  const [thread] = await db
    .select({
      id: aiThread.id,
      userId: aiThread.userId,
      activeRunBy: sql<
        string | null
      >`(select ${aiTurn.userId} from ${aiTurn} where ${runningTurn} order by ${aiTurn.position} desc limit 1)`,
    })
    .from(aiThread)
    .where(threadVisible(projectId, userId, threadId));
  if (!thread) throw new AiError("Chat not found.", 404);
  if (thread.userId !== userId && thread.activeRunBy !== userId && !canWrite)
    throw new AiError(
      "Only the person who started this run, the chat owner, or a project editor can stop it.",
      403,
    );
}
