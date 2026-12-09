import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  aiFinding,
  aiMessage,
  aiRequest,
  aiRun,
  aiThread,
  project,
  projectCollaborator,
  projectComment,
  projectCommentThread,
  projectGit,
  projectNode,
  session,
  subscription,
  user,
} from "@texfolia/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { chromium } from "playwright";
import * as v from "valibot";
import * as Y from "yjs";

import { applyChanges, assistantChange, revertEdits } from "#/lib/ai/revert";
import {
  threadHistorySchema,
  threadListSchema,
  threadSchema,
} from "#/lib/ai/threads";
import {
  encodeMultiplexClientMessage,
  scratchpadId,
} from "#/lib/collaboration/protocol";
import { GitRepository } from "#/lib/git/repository";
import { memoryFiles, repositoryArchive } from "#/lib/git/testing";
import { hashSource } from "#/lib/storage";

import { createProject } from "../src/lib/projects/projects.server";
import { withBuildsFixture } from "./builds/miniflare";
import { projectSocketUrl } from "./collaboration/client";
import {
  builtServerWorkerOptions,
  reserveLocalPort,
  signSessionCookieHeader,
} from "./harness";
import { testDatabase } from "./test-database";

const { connectionString: connection, db } = await testDatabase();
const directory = await mkdtemp(join(tmpdir(), "texfolia-ai-"));
const userId = crypto.randomUUID();
const freeId = crypto.randomUUID();
const viewerId = crypto.randomUUID();
const subscriptionId = crypto.randomUUID();
const viewerSubscriptionId = crypto.randomUUID();
const projectIds: string[] = [];
const secret = "ai-assistant-fixture-secret-not-for-production";
const accountId = "a".repeat(32);
const source =
  "\\documentclass{article}\n\\begin{document}\nOriginal text.\n\\end{document}\n";
const sourceHash = await hashSource(new TextEncoder().encode(source));
let objectKey = "";
let mode:
  | "tools"
  | "files"
  | "scratchpad"
  | "research"
  | "review"
  | "error"
  | "simple"
  | "slow" = "tools";
let call = 0;
let logCalls = 0;
let stripeChecks = 0;
let catalogCalls = 0;
const streamingTimers = new Set<ReturnType<typeof setInterval>>();
const inference: { headers: Pick<Headers, "get">; body: unknown }[] = [];
const meterEvents: URLSearchParams[] = [];
const compileJobs = new Map<string, string>();
const model = {
  id: "@cf/test/model",
  name: "Fixture model",
  pricing: { prompt: "0.000001", completion: "0.000002" },
  supported_parameters: ["tools", "max_tokens"],
  architecture: { input_modalities: ["text"], output_modalities: ["text"] },
};
const { port, origin } = await reserveLocalPort();
const builtWorker = await builtServerWorkerOptions({
  name: "ai-assistant-test",
  connectionString: connection,
  bindings: {
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: origin,
    STRIPE_SECRET_KEY: "sk_test_fixture",
    STRIPE_AI_PRICE_ID: "price_ai",
    STRIPE_AI_METER_EVENT_NAME: "ai_nanos",
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_AI_GATEWAY_ID: "test",
    CLOUDFLARE_AI_API_TOKEN: "fixture-ai-token",
  },
});
const mf = new Miniflare({
  ...withBuildsFixture(
    {
      ...builtWorker,
      outboundService: async (request) => {
        const url = new URL(request.url);
        if (url.hostname === "api.stripe.com") {
          if (!url.pathname.endsWith("/meter_events")) stripeChecks++;
          if (url.pathname === "/v1/prices/price_ai")
            return Response.json({
              id: "price_ai",
              currency: "usd",
              unit_amount_decimal: "0.0000001",
              recurring: {
                interval: "month",
                interval_count: 1,
                usage_type: "metered",
                meter: "mtr_ai",
              },
            });
          const subscriber = /^\/v1\/subscriptions\/sub_(pro|viewer)$/.exec(
            url.pathname,
          )?.[1];
          if (subscriber)
            return Response.json({
              id: `sub_${subscriber}`,
              customer: `cus_${subscriber}`,
              status: "active",
              items: { data: [{ id: "si_ai", price: { id: "price_ai" } }] },
            });
          if (url.pathname === "/v1/billing/meters/mtr_ai")
            return Response.json({
              id: "mtr_ai",
              event_name: "ai_nanos",
              status: "active",
              default_aggregation: { formula: "sum" },
              customer_mapping: {
                type: "by_id",
                event_payload_key: "stripe_customer_id",
              },
              value_settings: { event_payload_key: "value" },
            });
          if (url.pathname === "/v1/billing/meter_events") {
            const body = new URLSearchParams(await request.text());
            meterEvents.push(body);
            assert.equal(body.get("payload[value]"), "12000000");
            assert(
              ["cus_pro", "cus_viewer"].includes(
                body.get("payload[stripe_customer_id]") ?? "",
              ),
            );
            assert.equal(
              request.headers.get("Idempotency-Key"),
              body.get("identifier"),
            );
            return Response.json({
              object: "billing.meter_event",
              identifier: body.get("identifier"),
            });
          }
        }
        if (url.hostname === "api.crossref.org") {
          return Response.json({
            message: {
              items: [
                {
                  title: ["Collaborative LaTeX Verification"],
                  author: [{ given: "Ada", family: "Lovelace" }],
                  issued: { "date-parts": [[2026]] },
                  "container-title": ["Journal of Typesetting"],
                  DOI: "10.1000/texfolia-2026",
                  URL: "https://doi.org/10.1000/texfolia-2026",
                  abstract: "<jats:p>Verified collaborative editing.</jats:p>",
                },
              ],
            },
          });
        }
        if (url.hostname === "api.cloudflare.com") {
          assert.equal(
            request.headers.get("Authorization"),
            "Bearer fixture-ai-token",
          );
          if (url.pathname.endsWith("/ai/models/search")) {
            catalogCalls++;
            return Response.json({
              data: [
                model,
                { ...model, id: "@cf/test/second", name: "Second model" },
              ],
            });
          }
          if (url.pathname.includes("/logs/")) {
            logCalls++;
            return Response.json({
              success: true,
              result: {
                id: url.pathname.split("/").at(-1),
                model: model.id,
                cost: 0.01,
                tokens_in: 80,
                tokens_out: 20,
              },
            });
          }
          if (url.pathname.endsWith("/ai/v1/chat/completions")) {
            inference.push({
              headers: request.headers,
              body: await request.json(),
            });
            assert.equal(request.headers.get("cf-aig-gateway-id"), "test");
            assert.equal(request.headers.get("cf-aig-max-attempts"), "1");
            const metadata = v.parse(
              v.object({
                runId: v.pipe(v.string(), v.uuid()),
                requestId: v.pipe(v.string(), v.uuid()),
              }),
              JSON.parse(request.headers.get("cf-aig-metadata") ?? "{}"),
            );
            const [reserved] = await db
              .select()
              .from(aiRequest)
              .where(eq(aiRequest.id, metadata.requestId));
            assert(reserved, "Usage reservation is durable before inference");
            const headers = {
              "Content-Type": "text/event-stream",
              "cf-aig-log-id": crypto.randomUUID(),
            };
            if (mode === "error")
              return Response.json(
                {
                  error: {
                    message: "Provider fixture failed",
                    type: "provider_error",
                  },
                },
                { status: 500, headers },
              );
            const toolCalls = [
              { name: "list_files", args: {} },
              { name: "read_file", args: { path: "main.tex" } },
              {
                name: "edit_file",
                args: {
                  path: "main.tex",
                  version: objectKey,
                  edits: [
                    { oldText: "Original text.", newText: "Revised text." },
                  ],
                },
              },
              { name: "compile", args: { mainFile: "main.tex" } },
              {
                name: "read_compile_logs",
                args: {
                  jobId: [...compileJobs.keys()].at(-1) ?? crypto.randomUUID(),
                },
              },
            ];
            const fileToolCalls = [
              { name: "search_project", args: { query: "revised TEXT" } },
              {
                name: "edit_file",
                args: {
                  path: "main.tex",
                  version: objectKey,
                  // Out of order: replacements apply by position in one save.
                  edits: [
                    { oldText: "Revised text.", newText: "Final text." },
                    {
                      oldText: "\\documentclass{article}",
                      newText: "\\documentclass[11pt]{article}",
                    },
                  ],
                },
              },
              {
                name: "create_file",
                args: { path: "chapters/intro.tex", content: "Intro." },
              },
              {
                name: "rename_file",
                args: {
                  path: "chapters/intro.tex",
                  newPath: "sections/intro.tex",
                },
              },
              { name: "delete_file", args: { path: "sections" } },
            ];
            const scratchpadCalls = [{ name: "read_scratchpad", args: {} }];
            const researchCalls = [
              {
                name: "search_scholarly",
                args: {
                  query: "Collaborative LaTeX",
                  source: "crossref",
                  limit: 2,
                },
              },
              {
                name: "save_finding",
                args: {
                  kind: "research",
                  title: "Collaborative LaTeX Verification",
                  summary:
                    "Lovelace (2026) documents verified collaborative editing.",
                  sources: [
                    {
                      label: "Lovelace (2026)",
                      doi: "10.1000/texfolia-2026",
                      url: "https://doi.org/10.1000/texfolia-2026",
                    },
                  ],
                },
              },
            ];
            const reviewCalls = [
              {
                name: "add_review_comment",
                args: {
                  path: "main.tex",
                  quote: "Final text.",
                  body: "Clarify the hypothesis here before submission.",
                },
              },
            ];
            const tool =
              mode === "tools"
                ? toolCalls[call++]
                : mode === "files"
                  ? fileToolCalls[call++]
                  : mode === "scratchpad"
                    ? scratchpadCalls[call++]
                    : mode === "research"
                      ? researchCalls[call++]
                      : mode === "review"
                        ? reviewCalls[call++]
                        : undefined;
            const chunk = (delta: unknown, finish: string | null = null) => ({
              id: "completion-fixture",
              object: "chat.completion.chunk",
              created: 1,
              model: model.id,
              choices: [{ index: 0, delta, finish_reason: finish }],
            });
            const chunks: Array<
              ReturnType<typeof chunk> & {
                usage?: {
                  prompt_tokens: number;
                  completion_tokens: number;
                  total_tokens: number;
                };
              }
            > = tool
              ? [
                  chunk({
                    role: "assistant",
                    tool_calls: [
                      {
                        index: 0,
                        id: `call-${call}`,
                        type: "function",
                        function: {
                          name: tool.name,
                          arguments: JSON.stringify(tool.args),
                        },
                      },
                    ],
                  }),
                  chunk({}, "tool_calls"),
                ]
              : [
                  chunk({
                    role: "assistant",
                    content: "Updated main.tex and submitted a compile.",
                  }),
                  chunk({}, "stop"),
                ];
            chunks.push({
              ...chunk({}),
              choices: [],
              usage: {
                prompt_tokens: 80,
                completion_tokens: 20,
                total_tokens: 100,
              },
            });
            const data = `${chunks
              .map((c) => `data: ${JSON.stringify(c)}\n\n`)
              .join("")}data: [DONE]\n\n`;
            if (mode === "slow") {
              // Keep streaming until Stop; a fixed end time races slower CI browsers.
              const encoder = new TextEncoder();
              let timer: ReturnType<typeof setInterval>;
              return new Response(
                new ReadableStream({
                  start(controller) {
                    controller.enqueue(
                      encoder.encode(
                        `data: ${JSON.stringify(chunk({ role: "assistant", content: "Working…" }))}\n\n`,
                      ),
                    );
                    timer = setInterval(() => {
                      controller.enqueue(
                        encoder.encode(
                          `data: ${JSON.stringify(chunk({ content: "." }))}\n\n`,
                        ),
                      );
                    }, 100);
                    streamingTimers.add(timer);
                  },
                  cancel() {
                    clearInterval(timer);
                    streamingTimers.delete(timer);
                  },
                }),
                { headers },
              );
            }
            return new Response(data, { headers });
          }
        }
        throw new Error(
          `Unexpected external request: ${url.hostname}${url.pathname}`,
        );
      },
    },
    async (request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/changed")) return new Response(null, { status: 204 });
      if (path.endsWith("/compile")) {
        const id = request.headers.get("X-Compilation-Id");
        assert(id);
        compileJobs.set(id, path);
        return Response.json(
          {
            id,
            status: "queued",
            revision: 1,
            sourceRevision: 1,
            createdAt: new Date().toISOString(),
          },
          { status: 202 },
        );
      }
      if (path.includes("/jobs/"))
        return Response.json({
          id: path.split("/").at(-1),
          revision: 1,
          createdAt: new Date().toISOString(),
          status: "failed",
          error: "Fixture diagnostic",
          log: "main.tex:3: Undefined control sequence.",
          // What the compiler read in the build's log.
          diagnostics: [
            {
              severity: "error",
              kind: "error",
              source: "tex",
              message: "Undefined control sequence.",
              path: "main.tex",
              line: 3,
              hint: "A command is misspelled, or the package that defines it isn't loaded.",
            },
          ],
        });
      if (path.endsWith("/events"))
        return new Response(
          `${JSON.stringify({ revision: 0, current: null, latestBuild: null, stale: false, artifacts: null })}\n`,
        );
      if (path.endsWith("/pdf")) return new Response(null, { status: 404 });
      return Response.json({
        revision: 0,
        current: null,
        latestBuild: null,
        stale: false,
        artifacts: null,
      });
    },
  ),
  port,
  resourcePersistencePath: directory,
});
const cookies = new Map<string, string>();
async function actor(id: string) {
  await db.insert(user).values({
    id,
    name: "Assistant fixture",
    email: `${id}@example.com`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const token = crypto.randomUUID();
  await db.insert(session).values({
    id: crypto.randomUUID(),
    userId: id,
    token,
    expiresAt: new Date(Date.now() + 3600_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  cookies.set(id, signSessionCookieHeader(secret, token));
  const created = await createProject({
    db,
    ownerId: id,
    data: { id: crypto.randomUUID(), name: "Assistant test" },
  });
  projectIds.push(created.id);
  return created.id;
}
async function send(path: string, id: string, method = "GET", body?: unknown) {
  return mf.dispatchFetch(`${origin}${path}`, {
    method,
    headers: {
      Cookie: cookies.get(id) ?? "",
      Origin: origin,
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const resolverPath = builtWorker.modules.find(({ path }) =>
  path.includes("tanstack-start-server-fn-resolver"),
)?.path;
assert(resolverPath);
const resolver = await readFile(resolverPath, "utf8");
const bundledClient = await build({
  stdin: {
    contents:
      'export { createClientRpc } from "@tanstack/react-start/client-rpc";',
    resolveDir: new URL("../", import.meta.url).pathname,
  },
  bundle: true,
  write: false,
  format: "esm",
  define: {
    "process.env.TSS_SERVER_FN_BASE": JSON.stringify(`${origin}/_serverFn/`),
  },
  plugins: [
    {
      name: "start-client-options",
      setup(builder) {
        builder.onLoad({ filter: /getStartOptions\.js$/ }, () => ({
          contents: "export const getStartOptions = () => undefined;",
          loader: "js",
        }));
      },
    },
  ],
});
const clientScript = bundledClient.outputFiles[0]?.text;
assert(clientScript);
const { createClientRpc }: typeof import("@tanstack/react-start/client-rpc") =
  await import(
    `data:text/javascript;base64,${Buffer.from(clientScript).toString("base64")}`
  );
const aiMethods = {
  getAssistantConfiguration: "GET",
  saveAssistantPreferences: "POST",
  listProjectAssistantThreads: "GET",
  getProjectAssistantThread: "GET",
  changeProjectAssistantThread: "POST",
  generateCommitMessage: "POST",
} as const;
async function aiRpc<K extends keyof typeof aiMethods>(
  operation: K,
  userId: string,
  data: Parameters<
    (typeof import("#/lib/ai/assistant.functions"))[K]
  >[0]["data"],
) {
  const id = new RegExp(
    `"([a-f0-9]+)":\\s*\\{\\s*functionName: "${operation}_createServerFn_handler"`,
  ).exec(resolver)?.[1];
  assert(id, `Missing built server function ${operation}`);
  const response: unknown = await createClientRpc(id)({
    method: aiMethods[operation],
    data,
    headers: { Cookie: cookies.get(userId) ?? "", Origin: origin },
  });
  assert(response instanceof Response, `Expected a response from ${operation}`);
  return response;
}

function chatBody(modelId = model.id) {
  return {
    threadId: crypto.randomUUID(),
    runId: crypto.randomUUID(),
    messages: [
      {
        id: crypto.randomUUID(),
        role: "user",
        content: "Change Original text to Revised text and compile.",
      },
    ],
    tools: [],
    context: [],
    forwardedProps: { model: modelId },
  };
}
function toolNames(body: unknown) {
  return v
    .parse(
      v.object({
        tools: v.optional(
          v.array(v.object({ function: v.object({ name: v.string() }) })),
          [],
        ),
      }),
      body,
    )
    .tools.map((tool) => tool.function.name)
    .sort();
}
const readTools = [
  "git_diff",
  "git_status",
  "list_comments",
  "list_files",
  "list_findings",
  "list_skills",
  "lookup_reference",
  "read_compile_logs",
  "read_file",
  "read_finding",
  "read_scratchpad",
  "save_finding",
  "search_project",
  "search_scholarly",
];
const reviewTools = [
  "add_review_comment",
  "reply_review_comment",
  "resolve_review_comment",
];
const writeTools = [
  "compile",
  "create_file",
  "delete_file",
  "edit_file",
  "git_checkout",
  "git_commit",
  "git_create_branch",
  "git_pull",
  "git_push",
  "rename_file",
];
async function eventually(check: () => Promise<boolean>, label: string) {
  const deadline = Date.now() + 20_000;
  while (!(await check())) {
    assert(Date.now() < deadline, label);
    await Bun.sleep(50);
  }
}
const browser = await chromium.launch({ headless: true });
try {
  await mf.ready;
  const paidProject = await actor(userId);
  const freeProject = await actor(freeId);
  await db.insert(subscription).values({
    id: subscriptionId,
    referenceId: userId,
    plan: "pro",
    status: "active",
    stripeCustomerId: "cus_pro",
    stripeSubscriptionId: "sub_pro",
  });
  objectKey = `projects/${paidProject}/sources/${sourceHash}`;
  const bucket = await mf.getR2Bucket("SOURCES");
  await bucket.put(objectKey, source);
  await db
    .update(projectNode)
    .set({
      objectKey,
      sizeBytes: BigInt(new TextEncoder().encode(source).length),
    })
    .where(
      and(eq(projectNode.projectId, paidProject), eq(projectNode.kind, "text")),
    );
  const path = `/api/ai/${paidProject}`;
  assert.equal(
    (await send(`/api/ai/${freeProject}`, freeId, "POST", chatBody())).status,
    403,
  );
  assert.equal((await send(path, freeId, "POST", chatBody())).status, 404);
  assert.equal(
    (
      await aiRpc("getAssistantConfiguration", "anonymous", {
        projectId: paidProject,
      })
    ).status,
    401,
  );
  assert.equal(inference.length, 0, "denied requests never reach the model");
  for (const endpoint of ["get-access-token", "refresh-token"]) {
    assert.equal(
      (await send(`/api/auth/${endpoint}`, userId, "POST", {})).status,
      404,
    );
  }
  assert.equal(
    (
      await aiRpc("getAssistantConfiguration", userId, {
        projectId: paidProject,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await aiRpc("saveAssistantPreferences", userId, {
        projectId: paidProject,
        preferences: { defaultModel: "@cf/test/second", monthlyCapDollars: 25 },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await aiRpc("saveAssistantPreferences", userId, {
        projectId: paidProject,
        preferences: { defaultModel: "invalid", monthlyCapDollars: 25 },
      })
    ).status,
    400,
  );
  const firstThreadResponse = await aiRpc(
    "changeProjectAssistantThread",
    userId,
    { projectId: paidProject, action: { kind: "create" } },
  );
  assert.equal(firstThreadResponse.status, 200);
  const firstThread = v.parse(
    threadHistorySchema,
    await firstThreadResponse.json(),
  );
  const body = { ...chatBody(), threadId: firstThread.thread.id };
  const response = await send(path, userId, "POST", body);
  assert.equal(response.status, 200, await response.clone().text());
  const stream = await response.text();
  assert(stream.includes("TEXT_MESSAGE_CONTENT"), stream);
  assert(!stream.includes("RUN_ERROR"), stream);
  await eventually(
    async () =>
      (
        await db
          .select()
          .from(aiRequest)
          .innerJoin(aiRun, eq(aiRun.id, aiRequest.runId))
          .where(eq(aiRun.clientRunId, body.runId))
      ).every((r) => r.ai_request.status === "reported"),
    "successful run bills",
  );
  const savedHistory = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("getProjectAssistantThread", userId, {
        projectId: paidProject,
        threadId: body.threadId,
      })
    ).json(),
  );
  assert(savedHistory.messages.some((message) => message.role === "user"));
  assert(
    savedHistory.messages.some((message) =>
      message.parts.some((part) => part.type === "tool-call"),
    ),
    "tool calls survive server hydration",
  );
  assert(
    savedHistory.messages.some((message) =>
      message.parts.some(
        (part) =>
          part.type === "text" && part.content.includes("Updated main.tex"),
      ),
    ),
  );
  const otherProject = await createProject({
    db,
    ownerId: userId,
    data: { id: crypto.randomUUID(), name: "Other assistant project" },
  });
  projectIds.push(otherProject.id);
  assert.equal(
    (
      await aiRpc("getProjectAssistantThread", userId, {
        projectId: otherProject.id,
        threadId: body.threadId,
      })
    ).status,
    404,
    "threads are isolated by project",
  );
  assert.equal(
    (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: {
          kind: "rename",
          id: body.threadId,
          title: "Saved conversation",
        },
      })
    ).status,
    200,
  );
  const list = v.parse(
    v.object({ threads: v.array(threadSchema) }),
    await (
      await aiRpc("listProjectAssistantThreads", userId, {
        projectId: paidProject,
      })
    ).json(),
  );
  assert.equal(
    list.threads.find((thread) => thread.id === body.threadId)?.title,
    "Saved conversation",
  );
  assert.equal(inference.length, 6);
  assert(
    inference.every(
      (request) => request.headers.get("x-session-affinity") === body.threadId,
    ),
    "a thread's requests share one prefix-cache session",
  );
  assert.equal(meterEvents.length, 6);
  assert.equal(
    logCalls,
    6,
    "every inference request is priced from its own Gateway log",
  );
  assert(
    JSON.stringify(inference.at(-1)?.body).includes(
      "Undefined control sequence",
    ),
    "compile diagnostics reach the agent's next model turn",
  );
  assert.equal(compileJobs.size, 1);
  const nodes = await db.query.projectNode.findMany({
    where: { projectId: paidProject, kind: "text" },
  });
  const main = nodes.find((n) => n.name === "main.tex");
  assert(main?.objectKey);
  const saved = await bucket.get(main.objectKey);
  assert(saved);
  assert((await saved.text()).includes("Revised text."));
  assert.equal(
    (await send(path, userId, "POST", body)).status,
    409,
    "a duplicate run never repeats inference",
  );
  assert.deepEqual(
    toolNames(inference[0]?.body),
    [...readTools, ...reviewTools, ...writeTools].sort(),
    "editors receive read, research, review, and write tools",
  );
  assert.equal(
    stripeChecks,
    3,
    "the first run attaches the usage price, and later ones do not ask Stripe",
  );
  assert.equal(catalogCalls, 1, "requests share one model catalog");
  await actor(viewerId);
  await db.insert(subscription).values({
    id: viewerSubscriptionId,
    referenceId: viewerId,
    plan: "pro",
    status: "active",
    stripeCustomerId: "cus_viewer",
    stripeSubscriptionId: "sub_viewer",
  });
  await db
    .insert(projectCollaborator)
    .values({ projectId: paidProject, userId: viewerId, role: "viewer" });
  const viewerThread = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", viewerId, {
        projectId: paidProject,
        action: { kind: "create" },
      })
    ).json(),
  );
  mode = "simple";
  const viewerCalls = inference.length;
  const viewerRun = await send(path, viewerId, "POST", {
    ...chatBody(),
    threadId: viewerThread.thread.id,
  });
  assert.equal(viewerRun.status, 200, await viewerRun.clone().text());
  assert(!(await viewerRun.text()).includes("RUN_ERROR"));
  assert.equal(inference.length, viewerCalls + 1);
  assert.deepEqual(
    toolNames(inference.at(-1)?.body),
    readTools,
    "viewers receive only read tools",
  );
  const viewerSaved = await bucket.get(main.objectKey);
  assert(viewerSaved);
  assert((await viewerSaved.text()).includes("Revised text."));
  assert.equal(compileJobs.size, 1, "viewer runs never compile");
  const scratchpadNotes = "Scratchpad decision: submit on Friday.";
  const scratchpadDoc = new Y.Doc();
  scratchpadDoc.getText("source").insert(0, scratchpadNotes);
  const scratchpadSocket = (
    await mf.dispatchFetch(projectSocketUrl(origin, paidProject), {
      headers: {
        Cookie: cookies.get(userId) ?? "",
        Origin: origin,
        Upgrade: "websocket",
      },
    })
  ).webSocket;
  assert(scratchpadSocket);
  scratchpadSocket.accept();
  // A document takes edits once synchronized, in the order sent.
  scratchpadSocket.send(
    encodeMultiplexClientMessage({
      type: "sync",
      nodeId: scratchpadId,
      clientId: 1,
      vector: new Uint8Array([0]),
    }),
  );
  scratchpadSocket.send(
    encodeMultiplexClientMessage({
      type: "update",
      nodeId: scratchpadId,
      update: Y.encodeStateAsUpdate(scratchpadDoc),
    }),
  );
  scratchpadDoc.destroy();
  mode = "scratchpad";
  call = 0;
  const scratchpadCalls = inference.length;
  const scratchpadRun = await send(path, viewerId, "POST", {
    ...chatBody(),
    threadId: viewerThread.thread.id,
  });
  assert.equal(scratchpadRun.status, 200, await scratchpadRun.clone().text());
  assert(!(await scratchpadRun.text()).includes("RUN_ERROR"));
  scratchpadSocket.close();
  assert.equal(inference.length, scratchpadCalls + 2);
  assert(
    JSON.stringify(inference.at(-1)?.body).includes(scratchpadNotes),
    "viewers' assistants read the scratchpad",
  );
  const fileThread = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: { kind: "create" },
      })
    ).json(),
  );
  mode = "files";
  call = 0;
  objectKey = main.objectKey;
  const fileCalls = inference.length;
  const fileRun = await send(path, userId, "POST", {
    ...chatBody(),
    threadId: fileThread.thread.id,
  });
  assert.equal(fileRun.status, 200, await fileRun.clone().text());
  const fileStream = await fileRun.text();
  assert(!fileStream.includes("RUN_ERROR"), fileStream);
  assert.equal(inference.length, fileCalls + 6);
  const searched = JSON.stringify(inference[fileCalls + 1]?.body);
  assert(
    searched.includes("Revised text.") && searched.includes("total"),
    "case-insensitive search results reach the next model turn",
  );
  assert(
    !JSON.stringify(inference.slice(fileCalls)).includes('\\"context\\"'),
    "what undoes an edit is not sent to the model",
  );
  const fileHistory = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("getProjectAssistantThread", userId, {
        projectId: paidProject,
        threadId: fileThread.thread.id,
      })
    ).json(),
  );
  const fileNodes = await db.query.projectNode.findMany({
    where: { projectId: paidProject },
  });
  const edited = fileNodes.find((n) => n.id === main.id);
  assert(edited?.objectKey);
  assert.equal(
    await (await bucket.get(edited.objectKey))?.text(),
    "\\documentclass[11pt]{article}\n\\begin{document}\nFinal text.\n\\end{document}\n",
    "edit_file applies several replacements in one save",
  );
  const live = (name: string) =>
    fileNodes.filter((n) => n.name === name && n.deletedAt === null);
  const removed = (name: string) =>
    fileNodes.filter((n) => n.name === name && n.deletedAt !== null);
  const undoable = fileHistory.messages.flatMap(({ parts }) =>
    parts.flatMap((part) => {
      if (part.type !== "tool-call") return [];
      const change = assistantChange(
        part,
        parts.find(
          (result) =>
            result.type === "tool-result" && result.toolCallId === part.id,
        ) as Parameters<typeof assistantChange>[1],
      );
      return change ? [change] : [];
    }),
  );
  assert.deepEqual(
    undoable.map(({ kind }) => kind),
    ["edit", "create", "rename", "delete"],
    "saved chats hold the changes to undo",
  );
  const undone = undoable[0];
  assert(undone?.kind === "edit" && undone.nodeId === main.id);
  const finalText = await (await bucket.get(edited.objectKey))?.text();
  assert(finalText);
  const reverted = revertEdits(finalText, undone.edits);
  assert.deepEqual(reverted.outcomes, ["reverted", "reverted"]);
  assert.equal(
    applyChanges(finalText, reverted.changes),
    "\\documentclass{article}\n\\begin{document}\nRevised text.\n\\end{document}\n",
    "an edit reverts to what it replaced",
  );
  assert.equal(live("chapters")[0]?.kind, "folder", "create_file adds folders");
  assert.equal(live("intro.tex").length, 0, "delete_file removes the file");
  assert.equal(removed("sections").length, 1, "delete_file removes folders");
  const intro = removed("intro.tex")[0];
  assert.equal(
    intro?.parentId,
    removed("sections")[0]?.id,
    "rename_file moves the file into a created folder",
  );
  assert(intro?.objectKey);
  assert.equal(await (await bucket.get(intro.objectKey))?.text(), "Intro.");
  const git = new GitRepository();
  await git.init("https://github.com/fixture/project.git");
  git.overlay(memoryFiles({ "main.tex": source }));
  const initialCommit = await git.commit("Initial version", {
    name: "Test",
    email: "test@example.com",
  });
  const gitKey = `git/${paidProject}/fixture.bin`;
  await bucket.put(gitKey, await repositoryArchive(git));
  await db.insert(projectGit).values({
    projectId: paidProject,
    provider: "github",
    url: "https://github.com/fixture/project.git",
    objectKey: gitKey,
  });
  mode = "simple";
  const generated = await aiRpc("generateCommitMessage", userId, {
    projectId: paidProject,
  });
  assert.equal(generated.status, 200, await generated.clone().text());
  assert(
    v.parse(
      v.object({ message: v.pipe(v.string(), v.minLength(1)) }),
      await generated.json(),
    ).message,
  );
  const generationCall = inference.at(-1);
  assert(
    generationCall &&
      !JSON.stringify(generationCall.body).includes('"name":"git_commit"'),
    "message generation has no mutation tools",
  );
  const [linkedGit] = await db
    .select()
    .from(projectGit)
    .where(eq(projectGit.projectId, paidProject));
  assert.equal(linkedGit?.objectKey, gitKey, "generation does not commit");
  assert.equal((await git.status()).commits[0]?.oid, initialCommit);
  assert.equal(
    (await aiRpc("generateCommitMessage", freeId, { projectId: freeProject }))
      .status,
    403,
  );
  mode = "error";
  const failedMessage = await aiRpc("generateCommitMessage", userId, {
    projectId: paidProject,
  });
  assert.equal(
    failedMessage.status,
    503,
    "failed generation reports an error instead of suggesting a partial message",
  );
  const failureThread = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: { kind: "create" },
      })
    ).json(),
  );
  const failure = { ...chatBody(), threadId: failureThread.thread.id };
  const failed = await send(path, userId, "POST", failure);
  const failureStream = await failed.text();
  assert(failureStream.includes("RUN_ERROR"), failureStream);
  const [failureRun] = await db
    .select()
    .from(aiRun)
    .where(eq(aiRun.clientRunId, failure.runId));
  assert(failureRun);
  const failureRunId = failureRun.id;
  await eventually(async () => {
    const [r] = await db
      .select()
      .from(aiRequest)
      .where(eq(aiRequest.runId, failureRunId));
    return r?.status === "reported";
  }, "provider errors still bill");
  mode = "simple";
  mode = "slow";
  const left = { ...chatBody(), threadId: failureThread.thread.id };
  const leaving = new AbortController();
  const abandoned = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      Cookie: cookies.get(userId) ?? "",
      Origin: origin,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(left),
    signal: leaving.signal,
  });
  assert.equal(abandoned.status, 200);
  await abandoned.body?.getReader().read();
  const threadRun = async () =>
    (
      await db
        .select({ activeRunId: aiThread.activeRunId })
        .from(aiThread)
        .where(eq(aiThread.id, left.threadId))
    )[0]?.activeRunId;
  assert.equal(await threadRun(), left.runId);
  leaving.abort();
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(
    await threadRun(),
    left.runId,
    "a background DO run survives client disconnect",
  );
  const reconnect = new AbortController();
  const reattached = await fetch(
    `${origin}${path}?threadId=${encodeURIComponent(left.threadId)}`,
    {
      method: "GET",
      headers: { Cookie: cookies.get(userId) ?? "" },
      signal: reconnect.signal,
    },
  );
  assert.equal(reattached.status, 200);
  const reattachedChunk = await reattached.body?.getReader().read();
  assert(
    reattachedChunk?.value && reattachedChunk.value.byteLength > 0,
    "reconnecting client receives buffered and live SSE chunks",
  );
  reconnect.abort();
  const cancelResponse = await fetch(
    `${origin}${path}?threadId=${encodeURIComponent(left.threadId)}`,
    {
      method: "DELETE",
      headers: { Cookie: cookies.get(userId) ?? "", Origin: origin },
    },
  );
  assert.equal(cancelResponse.status, 200);
  assert.equal(
    (await cancelResponse.json<{ cancelled?: boolean }>()).cancelled,
    true,
  );
  await eventually(
    async () => (await threadRun()) === null,
    "explicit cancel frees the chat",
  );
  await eventually(async () => {
    const [abandonedRun] = await db
      .select({ status: aiRun.status, request: aiRequest.status })
      .from(aiRun)
      .innerJoin(aiRequest, eq(aiRequest.runId, aiRun.id))
      .where(eq(aiRun.clientRunId, left.runId));
    return (
      abandonedRun?.status === "aborted" && abandonedRun.request === "reported"
    );
  }, "explicitly cancelled run settles its usage");

  // Shared threads: private threads stay hidden; shared threads are visible and
  // continuable by project collaborators.
  const sharedThread = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: {
          kind: "create",
          title: "Shared collab",
          visibility: "private",
        },
      })
    ).json(),
  );
  assert.equal(
    (
      await aiRpc("getProjectAssistantThread", viewerId, {
        projectId: paidProject,
        threadId: sharedThread.thread.id,
      })
    ).status,
    404,
    "private thread is hidden from collaborators",
  );
  assert.equal(
    (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: {
          kind: "visibility",
          id: sharedThread.thread.id,
          visibility: "shared",
        },
      })
    ).status,
    200,
  );
  const viewerVisible = v.parse(
    threadListSchema,
    await (
      await aiRpc("listProjectAssistantThreads", viewerId, {
        projectId: paidProject,
      })
    ).json(),
  );
  assert(
    viewerVisible.threads.some(
      (t) => t.id === sharedThread.thread.id && t.visibility === "shared",
    ),
    "shared thread appears in collaborator thread list",
  );
  mode = "simple";
  const viewerCont = await send(path, viewerId, "POST", {
    ...chatBody(),
    threadId: sharedThread.thread.id,
  });
  assert.equal(viewerCont.status, 200, await viewerCont.clone().text());
  assert(!(await viewerCont.text()).includes("RUN_ERROR"));

  // Per-project concurrency limit (max 2 active runs per project).
  mode = "slow";
  const concThread1 = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: { kind: "create", title: "Conc 1" },
      })
    ).json(),
  );
  const concThread2 = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: { kind: "create", title: "Conc 2" },
      })
    ).json(),
  );
  const concThread3 = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: { kind: "create", title: "Conc 3" },
      })
    ).json(),
  );
  const c1Abort = new AbortController();
  const c2Abort = new AbortController();
  const c1 = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      Cookie: cookies.get(userId) ?? "",
      Origin: origin,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...chatBody(), threadId: concThread1.thread.id }),
    signal: c1Abort.signal,
  });
  const c2 = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      Cookie: cookies.get(userId) ?? "",
      Origin: origin,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...chatBody(), threadId: concThread2.thread.id }),
    signal: c2Abort.signal,
  });
  assert.equal(c1.status, 200);
  assert.equal(c2.status, 200);
  const c3 = await send(path, userId, "POST", {
    ...chatBody(),
    threadId: concThread3.thread.id,
  });
  assert.equal(c3.status, 429, "third concurrent project run is rate-limited");
  c1Abort.abort();
  c2Abort.abort();
  for (const tid of [concThread1.thread.id, concThread2.thread.id]) {
    await fetch(`${origin}${path}?threadId=${encodeURIComponent(tid)}`, {
      method: "DELETE",
      headers: { Cookie: cookies.get(userId) ?? "", Origin: origin },
    });
  }
  await eventually(async () => {
    const rows = await db
      .select({ activeRunId: aiThread.activeRunId })
      .from(aiThread)
      .where(
        inArray(aiThread.id, [concThread1.thread.id, concThread2.thread.id]),
      );
    return rows.every((r) => r.activeRunId === null);
  }, "cancelled concurrent runs free both threads");

  // Review mode: withholds write tools even for editors and anchors a real
  // Yjs review comment in project_comment_thread.
  const reviewThread = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: { kind: "create", title: "Review pass", mode: "review" },
      })
    ).json(),
  );
  mode = "review";
  call = 0;
  const reviewStartCalls = inference.length;
  const reviewRes = await send(path, userId, "POST", {
    ...chatBody(),
    threadId: reviewThread.thread.id,
  });
  assert.equal(reviewRes.status, 200, await reviewRes.clone().text());
  const reviewStream = await reviewRes.text();
  assert(!reviewStream.includes("RUN_ERROR"), reviewStream);
  assert.deepEqual(
    toolNames(inference[reviewStartCalls]?.body),
    [...readTools, ...reviewTools].sort(),
    "review mode withholds write tools even for editors",
  );
  const createdComments = await db
    .select({
      quote: projectCommentThread.quote,
      body: projectComment.body,
    })
    .from(projectCommentThread)
    .innerJoin(
      projectComment,
      eq(projectComment.threadId, projectCommentThread.id),
    )
    .where(eq(projectCommentThread.projectId, paidProject));
  assert(
    createdComments.some(
      (c) =>
        c.quote === "Final text." && c.body.includes("Clarify the hypothesis"),
    ),
    "review mode creates anchored Yjs comment thread",
  );

  // Research mode: queries scholarly API and saves structured cited finding.
  const researchThread = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: {
          kind: "create",
          title: "Literature review",
          mode: "research",
          visibility: "shared",
        },
      })
    ).json(),
  );
  mode = "research";
  call = 0;
  const researchRes = await send(path, userId, "POST", {
    ...chatBody(),
    threadId: researchThread.thread.id,
  });
  assert.equal(researchRes.status, 200, await researchRes.clone().text());
  const researchStream = await researchRes.text();
  assert(!researchStream.includes("RUN_ERROR"), researchStream);
  const findings = await db
    .select()
    .from(aiFinding)
    .where(eq(aiFinding.projectId, paidProject));
  assert(
    findings.some(
      (f) =>
        f.kind === "research" &&
        f.title === "Collaborative LaTeX Verification" &&
        f.sources.some((s) => s.doi === "10.1000/texfolia-2026"),
    ),
    "research mode saves verifiable cited findings for reuse across threads",
  );

  mode = "simple";
  const again = await send(path, userId, "POST", {
    ...chatBody(),
    threadId: left.threadId,
  });
  assert.equal(again.status, 200, await again.clone().text());
  assert(!(await again.text()).includes("RUN_ERROR"));
  await db.insert(aiThread).values(
    Array.from({ length: 199 }, (_, i) => ({
      userId,
      projectId: otherProject.id,
      title: `Chat ${i}`,
      updatedAt: new Date(Date.now() - (i + 1) * 1000),
    })),
  );
  const creations = await Promise.all(
    [0, 1, 2].map(() =>
      aiRpc("changeProjectAssistantThread", userId, {
        projectId: otherProject.id,
        action: { kind: "create" },
      }),
    ),
  );
  assert.deepEqual(
    creations.map(({ status }) => status).sort(),
    [200, 409, 409],
    "concurrent creations cannot pass the limit of 200 chats",
  );
  const firstPage = v.parse(
    threadListSchema,
    await (
      await aiRpc("listProjectAssistantThreads", userId, {
        projectId: otherProject.id,
      })
    ).json(),
  );
  assert.equal(firstPage.threads.length, 50);
  assert(firstPage.more);
  assert.equal(firstPage.threads[1]?.title, "Chat 0");
  const allThreads = v.parse(
    threadListSchema,
    await (
      await aiRpc("listProjectAssistantThreads", userId, {
        projectId: otherProject.id,
        limit: 200,
      })
    ).json(),
  );
  assert.equal(allThreads.threads.length, 200);
  assert(!allThreads.more);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const cookie = cookies.get(userId);
  assert(cookie);
  await context.addCookies([
    {
      name: "better-auth.session_token",
      value: cookie.slice(cookie.indexOf("=") + 1),
      url: origin,
    },
  ]);
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${origin}/project/${paidProject}`);
  await page
    .getByRole("toolbar", { name: "Right sidebar views" })
    .getByRole("button", { name: "Git", exact: true })
    .click();
  assert.equal(
    await page
      .getByRole("complementary", { name: "Agent history", exact: true })
      .count(),
    0,
    "History is hidden by default",
  );
  const gitPanel = page.locator('[data-testid="git-panel"]');
  await gitPanel.getByLabel("Current branch").waitFor();
  await gitPanel
    .getByRole("button", { name: "Review diff", exact: true })
    .click();
  await gitPanel.getByLabel("Working tree diff").waitFor();
  await gitPanel
    .getByRole("button", { name: "Generate message · Pro", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLTextAreaElement>(
        '[data-testid="git-panel"] textarea',
      )?.value.length,
  );
  assert(await gitPanel.getByLabel("Commit message").inputValue());
  assert.equal(
    (
      await db
        .select()
        .from(projectGit)
        .where(eq(projectGit.projectId, paidProject))
    )[0]?.objectKey,
    gitKey,
    "UI generation leaves history unchanged",
  );
  const gitScreenshots = new URL("../../../.audit/nat-267/", import.meta.url)
    .pathname;
  await mkdir(gitScreenshots, { recursive: true });
  await page.screenshot({
    path: join(gitScreenshots, "git-connected-desktop.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Close assistant", exact: true })
    .click();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForFunction(
    () =>
      !!document.querySelector<HTMLTextAreaElement>(
        '[data-testid="git-panel"] textarea',
      )?.value.length,
  );
  await gitPanel.getByLabel("Commit message").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: join(gitScreenshots, "git-connected-mobile.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Close project sidebar", exact: true })
    .click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .getByRole("toolbar", { name: "Right sidebar views" })
    .getByRole("button", { name: "Git", exact: true })
    .click();
  await gitPanel.getByLabel("Commit message").fill("Save revised document");
  await gitPanel
    .getByRole("button", { name: "Commit changes", exact: true })
    .click();
  await gitPanel.getByText("Working tree is clean.", { exact: true }).waitFor();
  await gitPanel.getByLabel("New branch name").fill("ui-draft");
  await gitPanel.getByRole("button", { name: "Create", exact: true }).click();
  await gitPanel.getByLabel("Current branch").selectOption("ui-draft");
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="git-panel"] option:checked')
        ?.textContent === "ui-draft",
  );
  await gitPanel
    .getByRole("button", { name: "Unlink repository", exact: true })
    .click();
  await gitPanel
    .getByRole("button", { name: "Unlink remote", exact: true })
    .click();
  await gitPanel.getByLabel("Repository URL").waitFor();
  assert.equal(
    (
      await db
        .select()
        .from(projectGit)
        .where(eq(projectGit.projectId, paidProject))
    ).length,
    0,
  );
  console.info("Checking persistent assistant UI");
  await page.getByRole("button", { name: "Toggle agents sidebar" }).click();
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await page.getByRole("button", { name: "Model for this chat" }).waitFor();
  const composer = page.getByRole("textbox", { name: "Message the assistant" });
  // The prompt is rich text; this is the message it would send.
  const message = async () =>
    (await page.locator("form[data-message]").getAttribute("data-message")) ??
    "";
  await composer.fill("Explain this project and @main");
  await page.getByRole("option", { name: "main.tex", exact: true }).waitFor();
  await composer.press("Enter");
  await eventually(
    async () => (await message()) === "Explain this project and @main.tex ",
    "A picked file is sent as its path",
  );
  await composer.press("Shift+Enter");
  await eventually(
    async () => (await message()).endsWith("\n"),
    "Shift+Enter starts a new line",
  );
  await composer.press("Enter");
  await page
    .getByRole("log")
    .getByText("Updated main.tex and submitted a compile.")
    .waitFor();
  await page
    .getByRole("button", { name: "Retry message", exact: true })
    .click();
  await page
    .getByRole("log")
    .getByText("Updated main.tex and submitted a compile.")
    .waitFor();
  console.info("Checking Stop after retry");
  mode = "slow";
  await page
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Continue, then stop.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByRole("log")
    .getByText(/^Working…/)
    .waitFor();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const lastCall = inference.at(-1);
  assert(lastCall);
  const stoppedRunId = v.parse(
    v.object({ runId: v.pipe(v.string(), v.uuid()) }),
    JSON.parse(lastCall.headers.get("cf-aig-metadata") ?? "{}"),
  ).runId;
  await eventually(async () => {
    const [run] = await db
      .select()
      .from(aiRun)
      .where(eq(aiRun.id, stoppedRunId));
    const requests = await db
      .select()
      .from(aiRequest)
      .where(eq(aiRequest.runId, stoppedRunId));
    return (
      run?.status === "aborted" &&
      requests.length === 1 &&
      requests[0]?.status === "reported"
    );
  }, "Stop aborts the provider stream and still bills its usage");
  mode = "simple";
  await page.locator("aside details").first().locator("summary").click();
  await page
    .getByRole("spinbutton", { name: "Monthly AI spend cap" })
    .fill("0");
  await page.getByRole("button", { name: "Save AI preferences" }).click();
  await page.getByText("AI preferences saved.", { exact: true }).waitFor();
  assert(
    await page
      .getByRole("textbox", { name: "Message the assistant" })
      .isDisabled(),
  );
  await page
    .getByRole("spinbutton", { name: "Monthly AI spend cap" })
    .fill("25");
  await page.getByRole("button", { name: "Save AI preferences" }).click();
  await eventually(
    async () =>
      !(await page
        .getByRole("textbox", { name: "Message the assistant" })
        .isDisabled()),
    "restoring the cap resumes chat",
  );
  await page.locator("aside details").first().locator("summary").click();
  await page.getByRole("button", { name: "Model for this chat" }).click();
  await page
    .getByRole("menuitemradio", { name: "Fixture model", exact: true })
    .click();
  console.info("Checking per-chat model override and new chat");
  await page.getByRole("button", { name: "New chat" }).click();
  await page
    .getByRole("button", { name: "Model for this chat" })
    .getByText("Second model", { exact: true })
    .waitFor();
  await page
    .getByRole("textbox", { name: "Message the assistant" })
    .fill("Explain this project.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByRole("log")
    .getByText("Updated main.tex and submitted a compile.")
    .waitFor();
  await page.getByRole("button", { name: "Send", exact: true }).waitFor();
  await page.reload();
  await page
    .getByRole("log")
    .getByText("Updated main.tex and submitted a compile.")
    .waitFor();
  await page
    .getByRole("button", { name: "Toggle chat history", exact: true })
    .click();
  await page
    .getByRole("complementary", { name: "Agent history", exact: true })
    .waitFor();
  const historyLayout = await page.evaluate(() => {
    const history = document.querySelector('[aria-label="Agent history"]');
    const agents = document.querySelector('[aria-label="AI assistant"]');
    const editor = document.querySelector(".cm-editor");
    if (!history || !agents || !editor) throw new Error("Missing agent layout");
    return {
      history: history.getBoundingClientRect().x,
      agents: agents.getBoundingClientRect().x,
      editor: editor.getBoundingClientRect().x,
    };
  });
  assert(
    historyLayout.history < historyLayout.agents &&
      historyLayout.agents < historyLayout.editor,
    "History is a separate pane to the left of Agents",
  );

  assert(
    await page
      .getByRole("navigation", { name: "Chat history" })
      .getByRole("button")
      .count(),
  );
  const finalThreads = await db
    .select()
    .from(aiThread)
    .where(eq(aiThread.projectId, paidProject));
  assert(finalThreads.length >= 4);
  const disposable = v.parse(
    threadHistorySchema,
    await (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: { kind: "create" },
      })
    ).json(),
  );
  assert.equal(
    (
      await aiRpc("changeProjectAssistantThread", userId, {
        projectId: paidProject,
        action: { kind: "delete", id: disposable.thread.id },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await aiRpc("getProjectAssistantThread", userId, {
        projectId: paidProject,
        threadId: disposable.thread.id,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await db
        .select()
        .from(aiMessage)
        .where(eq(aiMessage.threadId, disposable.thread.id))
    ).length,
    0,
  );
  await page
    .getByRole("button", { name: /^Manage chat / })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Chat name" })
    .fill("Reviewed thread");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "Chat history" })
    .getByRole("button", { name: "Reviewed thread", exact: true })
    .waitFor();
  await page.reload();
  await page
    .getByRole("navigation", { name: "Chat history" })
    .getByRole("button", { name: "Reviewed thread", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Manage chat Reviewed thread", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reviewed thread", exact: true })
    .waitFor({ state: "detached" });
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page
    .getByRole("button", { name: "Model for this chat", exact: true })
    .waitFor();
  await page
    .getByRole("navigation", { name: "Chat history" })
    .getByRole("button", { name: "Saved conversation", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Model for this chat", exact: true })
    .waitFor();
  assert(
    await page.locator('[data-slot="trace"]').count(),
    "saved tool calls use the structured Tool pattern",
  );
  const screenshots = new URL(
    "../../../.audit/nat-314/assistant/",
    import.meta.url,
  ).pathname;
  await mkdir(screenshots, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(screenshots, "assistant-desktop.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("complementary", { name: "AI assistant", exact: true })
    .waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "Toggle agents sidebar", exact: true })
    .click();
  await page
    .getByRole("complementary", { name: "AI assistant", exact: true })
    .waitFor();
  await page.screenshot({
    path: join(screenshots, "assistant-mobile.png"),
    fullPage: true,
    animations: "disabled",
  });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.info(
    `AI assistant and metered git commit messages passed: authenticated Worker SSE, server file tools, search, multi-edit, file create/rename/delete, read-only viewer tools, scratchpad reads, collaborative edits, compile tool, metering every call, provider errors, default model, duplicate run rejection, Free denial, and desktop/mobile UI. Screenshots: ${screenshots}`,
  );
} finally {
  for (const timer of streamingTimers) clearInterval(timer);
  await browser.close();
  await mf.dispose();
  const runs = await db
    .select({ id: aiRun.id })
    .from(aiRun)
    .where(inArray(aiRun.userId, [userId, viewerId]));
  if (runs.length) {
    await db.delete(aiRequest).where(
      inArray(
        aiRequest.runId,
        runs.map((r) => r.id),
      ),
    );
    await db.delete(aiRun).where(inArray(aiRun.userId, [userId, viewerId]));
  }
  await db
    .delete(subscription)
    .where(inArray(subscription.id, [subscriptionId, viewerSubscriptionId]));
  if (projectIds.length)
    await db.delete(project).where(inArray(project.id, projectIds));
  await db.delete(user).where(inArray(user.id, [userId, freeId, viewerId]));
  await db.$client.end();
  await rm(directory, { recursive: true, force: true });
}
