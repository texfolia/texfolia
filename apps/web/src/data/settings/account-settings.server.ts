import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import {
  aiSpend,
  getAiSettings,
  saveAiPreferences,
} from "~/data/billing/metering";
import { accessibleProjects } from "~/data/projects/projects.server";
import type { Db } from "~/db";
import { projectJob, projectNode, userSettings } from "~/db/schema";
import { aiConfig, gatewayModels } from "~/lib/ai/gateway.server";
import type { AiModel } from "~/lib/ai/schema";
import { nanoDollars } from "~/lib/billing/usage";
import { parseSettings, type Settings } from "~/lib/settings/settings.schema";

export async function getAccountAiSettings(db: Db, userId: string) {
  const settings = await getAiSettings(db, userId);
  let models: AiModel[] = [];
  let modelsError: string | null = null;
  try {
    models = await gatewayModels(aiConfig());
  } catch {
    modelsError =
      "The model catalog is unavailable. Try reloading this page later.";
  }
  return {
    defaultModel: settings.defaultModel,
    monthlyCapDollars: settings.monthlyCapNanos / nanoDollars,
    models,
    modelsError,
  };
}
export async function saveAccountAiSettings(
  db: Db,
  userId: string,
  data:
    | { kind: "model"; model: string | null }
    | { kind: "cap"; dollars: number },
) {
  if (
    data.kind === "model" &&
    data.model &&
    !(await gatewayModels(aiConfig())).some((model) => model.id === data.model)
  )
    throw new Error(
      "This model is no longer available. Reload the model catalog.",
    );
  await saveAiPreferences(
    db,
    userId,
    data.kind === "model"
      ? { defaultModel: data.model }
      : { monthlyCapNanos: Math.round(data.dollars * nanoDollars) },
  );
  return { saved: true };
}
export async function getAccountUsage(db: Db, userId: string) {
  const [projects, settings, spend] = await Promise.all([
    // Usage covers every accessible project, not one dashboard page.
    db.query.project.findMany({
      columns: { id: true },
      where: accessibleProjects(userId),
    }),
    getAiSettings(db, userId),
    aiSpend(db, userId),
  ]);
  const ids = projects.map((project) => project.id);
  const [storage] = ids.length
    ? await db
        .select({
          bytes: sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)`,
        })
        .from(projectNode)
        .where(
          and(
            inArray(projectNode.projectId, ids),
            isNull(projectNode.deletedAt),
          ),
        )
    : [];
  const [compiles] = ids.length
    ? await db
        .select({
          total: sql<number>`count(*)::int`,
          succeeded: sql<number>`count(*) filter (where ${projectJob.status} = 'succeeded')::int`,
          failed: sql<number>`count(*) filter (where ${projectJob.status} = 'failed')::int`,
        })
        .from(projectJob)
        .where(
          and(
            inArray(projectJob.projectId, ids),
            sql`${projectJob.createdAt} >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'`,
          ),
        )
    : [];
  return {
    monthlyCapDollars: settings.monthlyCapNanos / nanoDollars,
    spentDollars: spend.spent / nanoDollars,
    reservedDollars: spend.reserved / nanoDollars,
    needsReview: spend.needsReview,
    pendingRequests: spend.pendingRequests,
    sourceBytes: storage?.bytes ?? "0",
    projectCount: ids.length,
    compiles: compiles ?? { total: 0, succeeded: 0, failed: 0 },
  };
}

export async function readAccountSettings(db: Db, userId: string) {
  const [row] = await db
    .select({ settings: userSettings.settings })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return parseSettings(row?.settings);
}

export async function saveAccountSettings(
  db: Db,
  userId: string,
  settings: Settings,
) {
  await db
    .insert(userSettings)
    .values({
      userId,
      settings,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: {
        settings,
        updatedAt: new Date(),
      },
    });
}
