import {
  CLOUDFLARE_ACCOUNT_ID,
  CLOUDFLARE_AI_API_TOKEN,
  CLOUDFLARE_AI_GATEWAY_ID,
} from "$app/env/private";
import { error, json } from "@sveltejs/kit";
import { and, asc, desc, eq } from "drizzle-orm";

import { aiThread, aiTurn } from "#lib/server/db/schema.ts";
import { canWrite, resolveProjectAccess } from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

const ALLOWED_AI_MODELS = [
  "workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "anthropic/claude-sonnet-4-5",
  "openai/gpt-5-mini",
  "google-ai-studio/gemini-2.5-flash",
] as const;

export const GET: RequestHandler = async ({ params, locals, cookies, url }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access || !locals.user) throw error(404, "Project not found");

  const threads = await locals.db
    .select()
    .from(aiThread)
    .where(
      and(
        eq(aiThread.projectId, params.projectId),
        eq(aiThread.userId, locals.user.id),
      ),
    )
    .orderBy(desc(aiThread.updatedAt))
    .limit(20);

  const requestedId = url.searchParams.get("threadId");
  const activeThread = requestedId
    ? (threads.find((t) => t.id === requestedId) ?? threads[0])
    : threads[0];

  const turns = activeThread
    ? await locals.db
        .select()
        .from(aiTurn)
        .where(eq(aiTurn.threadId, activeThread.id))
        .orderBy(asc(aiTurn.position))
    : [];

  return json({
    models: ALLOWED_AI_MODELS,
    threads: threads.map((t) => ({
      id: t.id,
      title: t.title,
      model: t.model,
      updatedAt: t.updatedAt.toISOString(),
    })),
    activeThreadId: activeThread?.id ?? null,
    messages: turns.flatMap((turn) => [
      {
        role: "user" as const,
        text: String((turn.prompt as { text?: string })?.text ?? ""),
      },
      ...(turn.reply
        ? [
            {
              role: "assistant" as const,
              text: String((turn.reply as { text?: string })?.text ?? ""),
              proposal:
                (turn.reply as { proposal?: unknown })?.proposal ?? null,
            },
          ]
        : []),
    ]),
  });
};

export const DELETE: RequestHandler = async ({
  params,
  locals,
  cookies,
  url,
}) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access || !locals.user) throw error(404, "Project not found");
  const threadId = url.searchParams.get("threadId");
  if (!threadId) throw error(400, "threadId required");

  await locals.db
    .delete(aiThread)
    .where(
      and(
        eq(aiThread.id, threadId),
        eq(aiThread.projectId, params.projectId),
        eq(aiThread.userId, locals.user.id),
      ),
    );
  return json({ ok: true });
};

export const POST: RequestHandler = async ({
  params,
  request,
  locals,
  cookies,
}) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access || !locals.user || !canWrite(access.role)) {
    throw error(403, "Write access required to run the project assistant.");
  }

  const body = (await request.json().catch(() => null)) as {
    threadId?: string | null;
    prompt?: string;
    model?: string;
    activeFile?: string;
    content?: string;
    stream?: boolean;
  } | null;
  const prompt = body?.prompt?.trim();
  if (!prompt) throw error(400, "Prompt required");

  const model = ALLOWED_AI_MODELS.includes(
    body?.model as (typeof ALLOWED_AI_MODELS)[number],
  )
    ? body!.model!
    : ALLOWED_AI_MODELS[0];

  const activeFile = body?.activeFile ?? "main.tex";
  let replyText = `Suggested update for ${activeFile} (${model}): review the proposed snippet below and approve to apply it to your manuscript.`;
  let proposal: {
    file: string;
    snippet: string;
    summary: string;
  } | null = null;

  const localAiBase =
    typeof process !== "undefined" ? process.env.AI_BASE_URL?.trim() : "";
  const gatewayUrl = localAiBase
    ? `${localAiBase.replace(/\/$/, "")}/chat/completions`
    : CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_AI_GATEWAY_ID
      ? `https://gateway.ai.cloudflare.com/v1/${CLOUDFLARE_ACCOUNT_ID}/${CLOUDFLARE_AI_GATEWAY_ID}/compat/chat/completions`
      : null;

  if (gatewayUrl && (localAiBase || CLOUDFLARE_AI_API_TOKEN)) {
    const res = await fetch(gatewayUrl, {
      method: "POST",
      headers: {
        ...(CLOUDFLARE_AI_API_TOKEN
          ? { Authorization: `Bearer ${CLOUDFLARE_AI_API_TOKEN}` }
          : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "You are Texfolia, a concise LaTeX writing and typesetting assistant. Provide clear, directly usable LaTeX snippets.",
          },
          {
            role: "user",
            content: `Project: ${access.project.name}\nFile: ${activeFile}\n\n${body?.content ? `Current excerpt:\n${body.content.slice(0, 4000)}\n\n` : ""}Request: ${prompt}`,
          },
        ],
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      if (data.choices?.[0]?.message?.content) {
        replyText = data.choices[0].message.content;
      }
    }
  } else {
    proposal = {
      file: activeFile,
      summary: `Insert LaTeX note for: ${prompt.slice(0, 48)}`,
      snippet: `% Assistant suggestion (${model})\n% ${prompt.replace(/\n/g, " ")}\n`,
    };
  }

  let threadId = body?.threadId ?? null;
  if (threadId) {
    // Enforce thread ownership
    const [owned] = await locals.db
      .select({ id: aiThread.id })
      .from(aiThread)
      .where(
        and(
          eq(aiThread.id, threadId),
          eq(aiThread.projectId, params.projectId),
          eq(aiThread.userId, locals.user.id),
        ),
      )
      .limit(1);
    if (!owned) throw error(403, "Thread access denied");
  } else {
    const [created] = await locals.db
      .insert(aiThread)
      .values({
        userId: locals.user.id,
        projectId: params.projectId,
        title: prompt.slice(0, 60),
        model,
      })
      .returning();
    threadId = created.id;
  }

  const existingTurns = await locals.db
    .select({ position: aiTurn.position })
    .from(aiTurn)
    .where(eq(aiTurn.threadId, threadId))
    .orderBy(desc(aiTurn.position))
    .limit(1);
  const nextPos = (existingTurns[0]?.position ?? 0) + 1;

  await locals.db.insert(aiTurn).values({
    threadId,
    position: nextPos,
    userId: locals.user.id,
    clientRunId: crypto.randomUUID(),
    status: "succeeded",
    model,
    prompt: { text: prompt, activeFile },
    reply: { text: replyText, proposal },
    finishedAt: new Date(),
  });

  await locals.db
    .update(aiThread)
    .set({ updatedAt: new Date(), model })
    .where(eq(aiThread.id, threadId));

  const wantsStream =
    body?.stream ||
    request.headers.get("accept")?.includes("text/event-stream");
  if (wantsStream) {
    const encoder = new TextEncoder();
    const words = replyText.split(/(\s+)/);
    const stream = new ReadableStream({
      start(controller) {
        for (const chunk of words) {
          controller.enqueue(
            encoder.encode(
              `event: delta\ndata: ${JSON.stringify({ text: chunk })}\n\n`,
            ),
          );
        }
        if (proposal) {
          controller.enqueue(
            encoder.encode(
              `event: proposal\ndata: ${JSON.stringify(proposal)}\n\n`,
            ),
          );
        }
        controller.enqueue(
          encoder.encode(
            `event: done\ndata: ${JSON.stringify({ threadId, model })}\n\n`,
          ),
        );
        controller.close();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
      },
    });
  }

  return json({ threadId, model, reply: replyText, proposal });
};
