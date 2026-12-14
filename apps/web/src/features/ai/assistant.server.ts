import { env, waitUntil } from "cloudflare:workers";

import type { Db } from "~/db";
import type { AiPayer } from "~/features/billing/entitlements";
import { reconcileAiUsage } from "~/features/billing/metering";
import type { Auth } from "~/lib/auth/auth";

import {
  aiAccess,
  aiErrorResponse,
  assistantConfiguration,
  checkAiOrigin,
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
  payer,
}: {
  db: Db;
  userId: string;
  payer: Pick<AiPayer, "organizationId">;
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
  return assistantConfiguration({ db, userId, payer, config });
}
