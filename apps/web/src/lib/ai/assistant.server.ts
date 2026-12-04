import type { Db } from "@texfolia/db";
import { env, waitUntil } from "cloudflare:workers";

import type { Auth } from "#/lib/auth";
import { reconcileAiUsage } from "#/lib/billing/metering";

import {
  aiAccess,
  aiErrorResponse,
  assistantConfiguration,
  checkAiOrigin,
  readAiBody,
  startAssistant,
} from "./chat.server";
import { aiConfig, gatewayRequestCost } from "./gateway.server";

export async function assistantRequest({
  request,
  projectId,
  context,
  operation,
  sameOrigin = false,
}: {
  request: Request;
  projectId: string;
  context: { db: Db; auth: Auth };
  operation: (access: Awaited<ReturnType<typeof aiAccess>>) => Promise<unknown>;
  sameOrigin?: boolean;
}) {
  try {
    if (sameOrigin) checkAiOrigin(request);
    const access = await aiAccess({ request, projectId, ...context });
    const result = await operation(access);
    return result instanceof Response
      ? result
      : Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return aiErrorResponse(error);
  }
}

export async function reconcileAssistant({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}) {
  const config = aiConfig();
  const { retryAfterSeconds } = await reconcileAiUsage({
    db,
    config,
    requestCost: gatewayRequestCost(config),
    userId,
  });
  if (retryAfterSeconds !== null)
    waitUntil(
      env.BACKGROUND.send(
        { kind: "reconcile-ai-usage" },
        { delaySeconds: retryAfterSeconds + 5 },
      ).catch((error: unknown) => {
        console.error({ event: "ai_reconcile_schedule_failed", error });
      }),
    );
  return assistantConfiguration({ db, userId, config });
}

export async function runAssistant({
  request,
  projectId,
  access,
  purpose,
}: {
  request: Request;
  projectId: string;
  access: Awaited<ReturnType<typeof aiAccess>>;
  purpose?: "commit-message";
}) {
  return startAssistant({
    request,
    projectId,
    waitUntil,
    connectionString: env.HYPERDRIVE.connectionString,
    env,
    scheduleReconcile: async (runId, delaySeconds) => {
      await env.BACKGROUND.send(
        { kind: "reconcile-ai-usage", runId },
        { delaySeconds },
      );
    },
    ...access,
    body: purpose === "commit-message" ? {} : await readAiBody(request),
    config: aiConfig(),
    purpose,
  });
}
