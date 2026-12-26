import type { chatParamsFromRequestBody } from "@tanstack/ai";
import { and, desc, eq } from "drizzle-orm";
import * as v from "valibot";

import { agentCostNanos } from "#lib/billing/pricing.ts";
import {
  agentRequestSchema,
  type AgentRunRequest,
} from "#lib/projects/agent-settings.ts";
import type { AgentModel } from "#lib/server/agent/catalog.ts";
import { listChanges } from "#lib/server/agent/changes.ts";
import { reserveAgentBudget } from "#lib/server/billing/ledger.ts";
import type { Db } from "#lib/server/db/index.ts";
import { aiInterrupt, aiRun, aiThread, user } from "#lib/server/db/schema.ts";
import {
  type ProjectAccess,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";
import { parseSettings } from "#lib/settings/settings.schema.ts";

export type AgentParams = Awaited<ReturnType<typeof chatParamsFromRequestBody>>;

const uuid = v.pipe(v.string(), v.uuid());
// TanStack AI names runs itself, and not with UUIDs.
export const runIdSchema = v.pipe(v.string(), v.regex(/^[\w-]{1,128}$/));

/** A run that may not start. The message is for the person who asked. */
export class AgentRefused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type AdmittedRun = {
  runId: string;
  threadId: string;
  access: ProjectAccess;
  user: { id: string; name: string; email: string };
  model: AgentModel;
  request: AgentRunRequest;
  activePath?: string;
  /** Files where the agent's earlier changes were taken back. */
  reverted?: string[];
  /** The new message, or none when the run continues after an approval. */
  messages: AgentParams["messages"];
  resume?: { items: NonNullable<AgentParams["resume"]>; parentRunId: string };
};

/** The most that the next model call can cost. */
export function modelCallNanos({
  rates,
  contextLength,
  outputLimit,
}: AgentModel) {
  return agentCostNanos(rates, contextLength, outputLimit);
}

/**
 * Records a run and reserves its first model call, or refuses it. The caller
 * makes sure that the thread has no other run in progress.
 */
export async function admitRun(
  db: Db,
  opts: { projectId: string; userId: string; params: AgentParams },
  catalog: AgentModel[],
): Promise<AdmittedRun> {
  const { projectId, userId, params } = opts;
  const { runId, threadId } = params;
  if (!v.is(uuid, threadId) || !v.is(runIdSchema, runId))
    throw new AgentRefused(400, "Valid thread and run IDs required");
  if (!catalog.length)
    throw new AgentRefused(
      503,
      "No compatible Workers AI models are available",
    );

  const [account] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      settings: user.settings,
    })
    .from(user)
    .where(eq(user.id, userId));
  if (!account) throw new AgentRefused(404, "Project not found");

  const chooseModel = (id: string) => {
    const model = catalog.find((item) => item.id === id);
    if (!model)
      throw new AgentRefused(
        400,
        `${id} is not available any more. Choose another model.`,
      );
    return model;
  };
  const turn = params.resume?.length
    ? await continuedTurn(db, opts, params.resume, chooseModel)
    : await newTurn(db, opts, (chosen) =>
        chooseModel(
          chosen ??
            (parseSettings(account.settings).ai.defaultModel || catalog[0]!.id),
        ),
      );

  const [created] = await db
    .insert(aiRun)
    .values({
      id: runId,
      threadId,
      userId,
      parentRunId: turn.resume?.parentRunId,
      model: turn.model.id,
      request: turn.request,
    })
    .onConflictDoNothing({ target: aiRun.id })
    .returning({ id: aiRun.id });
  if (!created)
    throw new AgentRefused(409, "This run already exists. Reconnect to it.");

  const refuse = async (status: number, message: string) => {
    await db
      .update(aiRun)
      .set({ status: "failed", error: message, finishedAt: new Date() })
      .where(eq(aiRun.id, runId));
    throw new AgentRefused(status, message);
  };
  // Checked once the run is recorded, so that taking someone's access away
  // either finds the run or is seen here.
  const access = await resolveProjectAccess(db, projectId, userId);
  if (!access) return refuse(404, "Project not found");
  const reserved = await reserveAgentBudget(db, {
    organizationId: access.project.organizationId,
    userId,
    projectId,
    runId,
    maximumNanos: modelCallNanos(turn.model),
    rates: turn.model.rates,
  });
  if (!reserved)
    return refuse(
      402,
      "This organization has insufficient remaining AI allowance",
    );
  if (turn.resume)
    await db
      .update(aiRun)
      .set({ status: "completed", finishedAt: new Date() })
      .where(eq(aiRun.id, turn.resume.parentRunId));
  const { id, name, email } = account;
  return { runId, threadId, access, user: { id, name, email }, ...turn };
}

type Turn = Pick<
  AdmittedRun,
  "model" | "request" | "activePath" | "reverted" | "messages" | "resume"
>;

async function newTurn(
  db: Db,
  { projectId, userId, params }: Parameters<typeof admitRun>[1],
  chooseModel: (chosen?: string) => AgentModel,
): Promise<Turn> {
  const parsed = v.safeParse(agentRequestSchema, params.forwardedProps);
  const message = params.messages.at(-1);
  const prompt = message ? messageText(message).trim() : "";
  if (!parsed.success || message?.role !== "user" || !prompt)
    throw new AgentRefused(400, "Invalid message or settings");
  const settings = parsed.output;

  const findThread = async () => {
    const [row] = await db
      .select()
      .from(aiThread)
      .where(eq(aiThread.id, params.threadId));
    return row;
  };
  let thread = await findThread();
  const model = chooseModel(settings.model ?? thread?.model ?? undefined);
  if (!thread) {
    if (!(await resolveProjectAccess(db, projectId, userId)))
      throw new AgentRefused(404, "Project not found");
    await db
      .insert(aiThread)
      .values({
        id: params.threadId,
        projectId,
        userId,
        model: model.id,
        title: settings.title ?? prompt.slice(0, 60),
        mode: settings.mode,
        visibility: settings.visibility,
      })
      .onConflictDoNothing();
    thread = await findThread();
  }
  if (thread?.projectId !== projectId || thread.userId !== userId)
    throw new AgentRefused(404, "Chat not found");
  const [waiting] = await db
    .select({ id: aiInterrupt.id })
    .from(aiInterrupt)
    .where(
      and(
        eq(aiInterrupt.threadId, thread.id),
        eq(aiInterrupt.status, "pending"),
      ),
    )
    .limit(1);
  if (waiting)
    throw new AgentRefused(409, "Approve or reject the agent's request first");
  await db
    .update(aiThread)
    .set({ updatedAt: new Date(), model: model.id })
    .where(eq(aiThread.id, thread.id));
  const reverted = (await listChanges(db, thread.id))
    .filter((change) => change.reverted)
    .map(({ path }) => path);
  return {
    model,
    reverted: [...new Set(reverted)],
    request: { prompt, mode: thread.mode, permissions: settings.permissions },
    activePath: settings.activePath,
    messages: [message],
  };
}

/** An answered approval continues with the settings its run started with. */
async function continuedTurn(
  db: Db,
  { projectId, userId, params }: Parameters<typeof admitRun>[1],
  items: NonNullable<AgentParams["resume"]>,
  chooseModel: (id: string) => AgentModel,
): Promise<Turn> {
  const [paused] = await db
    .select({ id: aiRun.id, model: aiRun.model, request: aiRun.request })
    .from(aiInterrupt)
    .innerJoin(aiRun, eq(aiRun.id, aiInterrupt.runId))
    .innerJoin(aiThread, eq(aiThread.id, aiInterrupt.threadId))
    .where(
      and(
        eq(aiThread.id, params.threadId),
        eq(aiThread.projectId, projectId),
        eq(aiThread.userId, userId),
        eq(aiInterrupt.status, "pending"),
      ),
    )
    .orderBy(desc(aiInterrupt.requestedAt))
    .limit(1);
  if (!paused?.request)
    throw new AgentRefused(409, "This request was already answered");
  return {
    model: chooseModel(paused.model),
    request: paused.request,
    messages: [],
    resume: { items, parentRunId: paused.id },
  };
}

function messageText(message: AgentParams["messages"][number]) {
  if ("parts" in message)
    return message.parts
      .flatMap((part) => (part.type === "text" ? [part.content] : []))
      .join("");
  return typeof message.content === "string" ? message.content : "";
}
