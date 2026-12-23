import { DATABASE_URL } from "$app/env/private";
import { error, json } from "@sveltejs/kit";
import {
  chatParamsFromRequestBody,
  type ModelMessage,
  resolveResumeRunId,
  resumeServerSentEventsResponse,
  type StreamDurability,
  toServerSentEventsResponse,
  type UIMessage,
} from "@tanstack/ai";
import { waitUntil } from "cloudflare:workers";
import { and, asc, desc, eq, gt, or, sql } from "drizzle-orm";
import * as v from "valibot";

import { agentCatalog } from "#lib/server/agent/catalog.ts";
import { agentDurability } from "#lib/server/agent/durability.ts";
import {
  agentAdapter,
  type AgentReply,
  MAX_ITERATIONS,
  RUN_TIMEOUT_MS,
  runProjectAgent,
} from "#lib/server/agent/run.ts";
import { reserveAgentBudget } from "#lib/server/billing/ledger.ts";
import { agentCostNanos } from "#lib/server/billing/pricing.ts";
import { notifyCollaborationExternalWrite } from "#lib/server/collaboration.ts";
import { createDb } from "#lib/server/db/index.ts";
import { aiThread, aiTurn, user } from "#lib/server/db/schema.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects/access.ts";
import { writeProjectFileByPath } from "#lib/server/projects/tree.ts";
import { parseSettings } from "#lib/settings/settings.schema.ts";

import type { RequestEvent, RequestHandler } from "./$types";

const uuid = v.pipe(v.string(), v.uuid());
const settings = {
  title: v.optional(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
  ),
  mode: v.optional(v.picklist(["edit", "research", "review"])),
  visibility: v.optional(v.picklist(["private", "shared"])),
};
const forwardedSchema = v.object({
  ...settings,
  activePath: v.optional(v.pipe(v.string(), v.maxLength(1024))),
  model: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(255))),
  editPolicy: v.optional(v.picklist(["deny", "ask", "allow"]), "ask"),
  permissionMode: v.optional(
    v.picklist(["read-only", "custom", "full"]),
    "custom",
  ),
  allowBuild: v.optional(v.boolean(), false),
  allowReview: v.optional(v.boolean(), false),
  allowGit: v.optional(v.boolean(), false),
});
const updateSchema = v.variant("action", [
  v.object({ action: v.literal("settings"), threadId: uuid, ...settings }),
  v.object({ action: v.literal("cancel"), threadId: uuid, clientRunId: uuid }),
  v.object({
    action: v.literal("proposal"),
    threadId: uuid,
    proposalId: uuid,
    accept: v.boolean(),
  }),
]);

async function authorized(event: RequestEvent) {
  const user = event.locals.user;
  if (!user) throw error(404, "Project not found");
  const access = await resolveProjectAccess(
    event.locals.db,
    event.params.projectId,
    user.id,
  );
  if (!access) throw error(404, "Project not found");
  return { access, userId: user.id };
}

function checkedId(id: string | null) {
  if (!id || !v.is(uuid, id)) throw error(400, "Valid thread ID required");
  return id;
}

function chatText(value: unknown) {
  const { text } = (value ?? {}) as { text?: unknown };
  return typeof text === "string" ? text : "";
}

function messageText(message: UIMessage | ModelMessage) {
  if ("parts" in message) {
    return message.parts
      .flatMap((part) => (part.type === "text" ? [part.content] : []))
      .join("");
  }
  return typeof message.content === "string" ? message.content : "";
}

function lastUserPrompt(messages: Array<UIMessage | ModelMessage>) {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role === "user") return messageText(message).trim();
  }
  return "";
}

async function resumeOwnedRun(event: RequestEvent, runId: string | null) {
  const { userId } = await authorized(event);
  if (!runId || !v.is(uuid, runId)) throw error(400, "Valid run ID required");
  const [turn] = await event.locals.db
    .select({ id: aiTurn.id })
    .from(aiTurn)
    .innerJoin(aiThread, eq(aiTurn.threadId, aiThread.id))
    .where(
      and(
        eq(aiTurn.clientRunId, runId),
        eq(aiThread.projectId, event.params.projectId),
        or(eq(aiThread.userId, userId), eq(aiThread.visibility, "shared")),
      ),
    )
    .limit(1);
  if (!turn) throw error(404, "Run not found");
}

export const GET: RequestHandler = async (event) => {
  const resumeRunId = resolveResumeRunId(event.request);
  if (resumeRunId) {
    const durability = agentDurability(event.request, event.locals.bindings);
    if (durability.resumeFrom() !== null) {
      await resumeOwnedRun(event, resumeRunId);
      return resumeServerSentEventsResponse({
        adapter: durability as StreamDurability,
      });
    }
  }

  const { userId } = await authorized(event);
  const {
    locals: { db },
    params: { projectId },
    url,
  } = event;
  const threads = await db
    .select()
    .from(aiThread)
    .where(
      and(
        eq(aiThread.projectId, projectId),
        or(eq(aiThread.userId, userId), eq(aiThread.visibility, "shared")),
      ),
    )
    .orderBy(desc(aiThread.updatedAt))
    .limit(50);
  const requested = url.searchParams.get("threadId");
  const active = requested
    ? threads.find((thread) => thread.id === requested)
    : threads[0];
  if (requested && !active) throw error(404, "Thread not found");

  const turns = active
    ? await db
        .select()
        .from(aiTurn)
        .where(eq(aiTurn.threadId, active.id))
        .orderBy(asc(aiTurn.position))
    : [];
  return json(
    {
      threads: threads.map(
        ({ id, title, model, mode, visibility, updatedAt, userId: owner }) => ({
          id,
          title,
          model,
          mode,
          visibility,
          updatedAt,
          owned: userId === owner,
        }),
      ),
      activeThreadId: active?.id ?? null,
      turns: turns.map(
        ({
          id,
          clientRunId,
          userId: runner,
          prompt,
          reply,
          status,
          createdAt,
        }) => ({
          id,
          clientRunId,
          owned: userId === runner,
          prompt: chatText(prompt),
          reply,
          status:
            status === "running" &&
            Date.now() - createdAt.getTime() > RUN_TIMEOUT_MS + 5000
              ? "failed"
              : status,
        }),
      ),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
};

export const DELETE: RequestHandler = async (event) => {
  const { userId } = await authorized(event);
  const threadId = checkedId(event.url.searchParams.get("threadId"));
  const {
    locals: { db },
    params: { projectId },
  } = event;
  const [running] = await db
    .select({ id: aiTurn.id })
    .from(aiTurn)
    .where(
      and(
        eq(aiTurn.threadId, threadId),
        eq(aiTurn.status, "running"),
        gt(aiTurn.createdAt, new Date(Date.now() - RUN_TIMEOUT_MS - 5000)),
      ),
    )
    .limit(1);
  if (running) throw error(409, "Stop the run before deleting the chat");
  await db
    .delete(aiThread)
    .where(
      and(
        eq(aiThread.id, threadId),
        eq(aiThread.projectId, projectId),
        eq(aiThread.userId, userId),
      ),
    );
  return json({ ok: true });
};

export const PATCH: RequestHandler = async (event) => {
  const { access, userId } = await authorized(event);
  const {
    locals,
    params: { projectId },
  } = event;
  const parsed = v.safeParse(
    updateSchema,
    await event.request.json().catch(() => null),
  );
  if (!parsed.success) throw error(400, "Invalid agent action");
  const body = parsed.output;
  const [thread] = await locals.db
    .select()
    .from(aiThread)
    .where(
      and(
        eq(aiThread.id, body.threadId),
        eq(aiThread.projectId, projectId),
        eq(aiThread.userId, userId),
      ),
    );
  if (!thread) throw error(404, "Thread not found");
  if (body.action === "settings") {
    await locals.db
      .update(aiThread)
      .set({
        title: body.title,
        mode: body.mode,
        visibility: body.visibility,
        updatedAt: new Date(),
      })
      .where(eq(aiThread.id, thread.id));
  } else if (body.action === "cancel") {
    await locals.db
      .update(aiTurn)
      .set({ status: "aborted", finishedAt: new Date() })
      .where(
        and(
          eq(aiTurn.threadId, thread.id),
          eq(aiTurn.clientRunId, body.clientRunId),
          eq(aiTurn.userId, userId),
          eq(aiTurn.status, "running"),
        ),
      );
  } else {
    if (!canWrite(access.role)) throw error(403, "Write access required");
    const written = await locals.db.transaction(async (tx) => {
      const turns = await tx
        .select()
        .from(aiTurn)
        .where(
          and(
            eq(aiTurn.threadId, thread.id),
            sql`${aiTurn.reply} -> 'proposals' @> ${JSON.stringify([{ id: body.proposalId }])}::jsonb`,
          ),
        )
        .for("update");
      const turn = turns[0];
      const reply = turn?.reply as AgentReply | undefined;
      const proposal = reply?.proposals.find(
        (item) => item.id === body.proposalId,
      );
      if (
        !turn ||
        !proposal ||
        proposal.status !== "pending" ||
        !reply ||
        turn.status === "running"
      ) {
        throw error(409, "Proposal is unavailable");
      }
      if (!body.accept) {
        proposal.status = "rejected";
        await tx.update(aiTurn).set({ reply }).where(eq(aiTurn.id, turn.id));
        return null;
      }
      const saved = await writeProjectFileByPath(
        tx,
        locals.s3,
        projectId,
        proposal.path,
        proposal.content,
        { expectedObjectKey: proposal.revision },
      );
      if (!saved.ok) throw error(saved.status, saved.error);
      proposal.status = "accepted";
      await tx.update(aiTurn).set({ reply }).where(eq(aiTurn.id, turn.id));
      return { nodeId: saved.nodeId, text: proposal.content };
    });
    if (written)
      await notifyCollaborationExternalWrite(
        locals.bindings,
        projectId,
        written.nodeId,
        written.text,
      );
  }
  return json({ ok: true });
};

export const POST: RequestHandler = async (event) => {
  const { access, userId } = await authorized(event);
  const {
    locals,
    params: { projectId },
    request,
  } = event;
  const durability = agentDurability(request, locals.bindings);
  let params: Awaited<ReturnType<typeof chatParamsFromRequestBody>>;
  try {
    params = await chatParamsFromRequestBody(await request.json());
  } catch (cause) {
    if (cause instanceof Response) return cause;
    throw error(400, "Invalid prompt or model");
  }
  if (!v.is(uuid, params.threadId) || !v.is(uuid, params.runId)) {
    throw error(400, "Valid thread and run IDs required");
  }
  if (durability.resumeFrom() !== null) {
    await resumeOwnedRun(event, params.runId);
    return resumeServerSentEventsResponse({
      adapter: durability as StreamDurability,
    });
  }

  const forwarded = v.safeParse(forwardedSchema, params.forwardedProps ?? {});
  if (!forwarded.success) throw error(400, "Invalid prompt or model");
  const body = forwarded.output;
  const prompt = lastUserPrompt(params.messages);
  if (!prompt || prompt.length > 12_000)
    throw error(400, "Invalid prompt or model");

  const catalog = await agentCatalog().catch((cause) => {
    console.error("Workers AI catalog unavailable", cause);
    error(503, "Workers AI model catalog is unavailable");
  });
  if (!catalog.length)
    error(503, "No compatible Workers AI models are available");
  const [account] = await locals.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, userId));
  const preferred = parseSettings(account?.settings).ai.defaultModel;

  const connectionString =
    locals.bindings?.HYPERDRIVE?.connectionString ?? DATABASE_URL;
  if (!connectionString) error(503, "Database connection is unavailable");
  const { thread, turn, history, model, adapter } = await locals.db.transaction(
    async (tx) => {
      const [existing] = await tx
        .select()
        .from(aiThread)
        .where(
          and(
            eq(aiThread.id, params.threadId),
            eq(aiThread.projectId, projectId),
            eq(aiThread.userId, userId),
          ),
        )
        .for("update");
      const modelId =
        body.model ?? existing?.model ?? (preferred || catalog[0]?.id);
      const model = catalog.find(({ id }) => id === modelId);
      if (!model) error(400, "Choose an available Workers AI model");
      const adapter = agentAdapter(model.id, locals.bindings);
      if (!adapter) error(503, "Workers AI is unavailable");

      const [thread] = existing
        ? [existing]
        : await tx
            .insert(aiThread)
            .values({
              id: params.threadId,
              projectId,
              userId,
              model: model.id,
              title: body.title ?? prompt.slice(0, 60),
              mode: body.mode,
              visibility: body.visibility,
            })
            .returning();
      if (!thread) throw error(404, "Thread not found");
      const history = await tx
        .select()
        .from(aiTurn)
        .where(eq(aiTurn.threadId, thread.id))
        .orderBy(desc(aiTurn.position))
        .limit(12);
      if (history.some((row) => row.clientRunId === params.runId)) {
        throw error(
          409,
          "This run already exists. Open its transcript to reconnect.",
        );
      }
      if (
        history.some(
          (row) =>
            row.status === "running" &&
            Date.now() - row.createdAt.getTime() < RUN_TIMEOUT_MS + 5000,
        )
      ) {
        throw error(409, "A run is already in progress for this chat");
      }
      const [turn] = await tx
        .insert(aiTurn)
        .values({
          threadId: thread.id,
          userId,
          model: model.id,
          clientRunId: params.runId,
          position: (history[0]?.position ?? 0) + 1,
          prompt: {
            text: prompt,
            activePath: body.activePath,
            editPolicy: body.editPolicy,
            permissionMode: body.permissionMode,
            allowBuild: body.allowBuild,
            allowReview: body.allowReview,
            allowGit: body.allowGit,
          },
        })
        .returning();
      await tx
        .update(aiThread)
        .set({ updatedAt: new Date(), model: model.id })
        .where(eq(aiThread.id, thread.id));
      return { thread, turn, history, model, adapter };
    },
  );

  let reserved = false;
  try {
    reserved = await reserveAgentBudget(locals.db, {
      organizationId: access.project.organizationId,
      userId,
      projectId,
      turnId: turn.id,
      maximumNanos: agentCostNanos(
        model.rates,
        MAX_ITERATIONS * model.contextLength,
        MAX_ITERATIONS * model.outputLimit,
      ),
      rates: model.rates,
    });
  } finally {
    if (!reserved)
      await locals.db
        .update(aiTurn)
        .set({ status: "failed", finishedAt: new Date() })
        .where(eq(aiTurn.id, turn.id));
  }
  if (!reserved)
    throw error(
      402,
      "This organization has insufficient remaining AI allowance",
    );

  const runDb = await createDb(connectionString);
  const finished = Promise.withResolvers<void>();
  async function* stream() {
    try {
      yield* runProjectAgent({
        organizationId: access.project.organizationId,
        locals: { ...locals, db: runDb },
        projectId,
        userId,
        adapter,
        outputLimit: model.outputLimit,
        rates: model.rates,
        threadId: thread.id,
        turnId: turn.id,
        runId: params.runId,
        mode: thread.mode,
        allowBuild:
          body.permissionMode === "full" ||
          (body.permissionMode === "custom" && body.allowBuild),
        allowReview:
          body.permissionMode === "full" ||
          (body.permissionMode === "custom" && body.allowReview),
        allowGit:
          body.permissionMode === "full" ||
          (body.permissionMode === "custom" && body.allowGit),
        editPolicy:
          canWrite(access.role) && body.permissionMode !== "read-only"
            ? body.permissionMode === "full"
              ? "allow"
              : body.editPolicy
            : "deny",
        messages: [
          ...history
            .reverse()
            .filter((row) => row.status === "succeeded")
            .flatMap((row) => [
              {
                role: "user" as const,
                content: chatText(row.prompt).slice(0, 4000),
              },
              {
                role: "assistant" as const,
                content: chatText(row.reply).slice(0, 4000),
              },
            ]),
          {
            role: "user",
            content: body.activePath
              ? `Active file: ${body.activePath}\n\n${prompt}`
              : prompt,
          },
        ],
      });
    } finally {
      await runDb.$client.end();
      finished.resolve();
    }
  }

  const response = toServerSentEventsResponse(stream(), {
    durability: { adapter: durability as StreamDurability },
  });
  waitUntil(finished.promise);
  return response;
};
