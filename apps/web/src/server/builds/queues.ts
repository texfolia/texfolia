import * as v from "valibot";

import { jobIdSchema } from "~/lib/builds/build-schema";
import type { planSchema } from "~/lib/compile/telemetry-schema";
import { type DeliverEmail, emailJobSchema } from "~/lib/email/delivery";

import { isPaid } from "../../lib/builds/limits";
import type { ProjectCoordinatorCore } from "./coordinator";

const compileMessageSchema = v.object({
  projectId: jobIdSchema,
  revision: v.pipe(v.number(), v.integer(), v.gtValue(0)),
});
export type CompileMessage = v.InferOutput<typeof compileMessageSchema>;
const reconcileAiUsageMessageSchema = v.object({
  kind: v.literal("reconcile-ai-usage"),
  runId: v.optional(v.pipe(v.string(), v.uuid())),
});
const backgroundMessageSchema = v.variant("kind", [
  emailJobSchema,
  reconcileAiUsageMessageSchema,
]);
export const deadLetterError =
  "Compilation service failed after one queue retry; moved to compile-dlq. Recompile to try again.";
export const compileQueue = (plan: v.InferOutput<typeof planSchema>) =>
  isPaid(plan) ? "compile-pro" : "compile-free";

export async function processQueueMessage(options: {
  queue: string;
  body: unknown;
  attempts: number;
  coordinator: (
    projectId: string,
  ) => Pick<ProjectCoordinatorCore, "consume" | "fail">;
  deliverEmail: DeliverEmail;
  reconcileAiUsage?: (runId?: string) => Promise<void>;
}) {
  const { body, attempts, coordinator } = options;
  const queue = options.queue.replace(/-local$/, "");
  if (queue === "background") {
    const task = v.safeParse(backgroundMessageSchema, body);
    if (!task.success) {
      console.error("Invalid background queue message", {
        queue,
        attempts,
        error: task.issues,
      });
      return true;
    }
    // A failed delivery throws, so the queue retries it.
    if (task.output.kind === "email")
      await options.deliverEmail(task.output.message);
    else await options.reconcileAiUsage?.(task.output.runId);
    return true;
  }
  const parsed = v.safeParse(compileMessageSchema, body);
  if (!parsed.success) {
    console.error("Invalid compile queue message", {
      queue,
      attempts,
      error: parsed.issues,
    });
    return true;
  }
  const message = parsed.output;
  if (queue === "compile-dlq") {
    console.error("Compile dead-letter message", {
      ...message,
      attempts,
      error: deadLetterError,
    });
    await coordinator(message.projectId).fail(message.revision);
    return true;
  }
  if (queue !== "compile-pro" && queue !== "compile-free")
    throw new Error(`Unknown compiler queue: ${queue}`);
  return coordinator(message.projectId).consume(message.revision);
}
