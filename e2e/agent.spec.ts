import type { Page } from "@playwright/test";

import { localPorts } from "../apps/web/cloudflare.shared.ts";
import { runLog } from "../apps/web/src/lib/server/agent/durability.ts";
import {
  callTool,
  followLog,
  readUntil,
  say,
  ScriptedModel,
  scriptedServer,
  streamThrough,
} from "../apps/web/src/lib/server/agent/testing.ts";
import { article, createProject, expect, test } from "./support.ts";

test.beforeEach(({ account: _account }) => {});

/*
 * The panel talks to TanStack AI's server with a scripted model, in place of
 * the endpoint that would call Workers AI.
 */
async function serve(
  page: Page,
  server: ReturnType<typeof scriptedServer>,
  before?: (runId: string) => Promise<void>,
) {
  const cancelled: string[] = [];
  await page.route(/\/api\/ai\/[^/]+(?:\/cancel)?(?:\?|$)/, async (route) => {
    const request = route.request();
    const body = request.postData() ?? undefined;
    if (request.url().endsWith("/cancel")) {
      cancelled.push((JSON.parse(body!) as { runId: string }).runId);
      return route.fulfill({ status: 204 });
    }
    if (body) await before?.((JSON.parse(body) as { runId: string }).runId);
    const response = await server.handle(
      new Request(request.url(), {
        method: request.method(),
        headers: await request
          .allHeaders()
          .then((headers) =>
            Object.fromEntries(
              Object.entries(headers).filter(([name]) => !name.startsWith(":")),
            ),
          ),
        body,
      }),
    );
    await route
      .fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      })
      // The page may have stopped waiting.
      .catch(() => {});
  });
  return cancelled;
}

async function openAgent(page: Page) {
  await page
    .getByRole("toolbar", { name: "Agent tools", exact: true })
    .getByRole("button", { name: "Agent", exact: true })
    .click();
}

async function ask(page: Page, text: string) {
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}

const edit = callTool(
  "edit_file",
  {
    path: "main.tex",
    edits: [{ oldText: "Old claim.", newText: "New claim." }],
  },
  "call_0",
);

test("an edit shows its exact change and waits for approval across reloads", async ({
  page,
}) => {
  await createProject(page, "Approved", article("Old claim."));
  const server = scriptedServer([edit, say(["I revised the claim."])]);
  await serve(page, server);
  await openAgent(page);
  await ask(page, "Revise the claim");

  const approval = page.getByRole("region", { name: "Approve edit file" });
  await expect(approval).toContainText("main.tex");
  await expect(approval).toContainText("Old claim.");
  await expect(approval).toContainText("New claim.");
  await expect(
    page.getByText(/edit file · Waiting for approval/),
  ).toBeVisible();
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.fill("Another question");
  await expect(page.getByRole("button", { name: "Send message" })).toHaveCount(
    0,
  );
  expect(server.applied).toEqual([]);

  // Loading the chat again finds the same request, without a new model call.
  await page.reload();
  await expect(approval).toContainText("New claim.");
  expect(server.model.calls).toBe(1);

  await approval.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("I revised the claim.")).toBeVisible();
  await expect(approval).toHaveCount(0);
  expect(server.applied).toHaveLength(1);
  expect(server.model.calls).toBe(2);
});

test("a rejected edit is not applied and the chat goes on", async ({
  page,
}) => {
  await createProject(page, "Rejected", article("Old claim."));
  const server = scriptedServer([edit, say(["I left it alone."])]);
  await serve(page, server);
  await openAgent(page);
  await ask(page, "Revise the claim");
  await page
    .getByRole("region", { name: "Approve edit file" })
    .getByRole("button", { name: "Reject" })
    .click();
  await expect(page.getByText("I left it alone.")).toBeVisible();
  expect(server.applied).toEqual([]);
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeVisible();
});

test("stopping cancels the run on the server", async ({ page }) => {
  await createProject(page, "Stopped");
  const started: string[] = [];
  const cancelled = await serve(
    page,
    scriptedServer([say(["Too late."])]),
    (runId) => {
      started.push(runId);
      return new Promise(() => {});
    },
  );
  await openAgent(page);
  await ask(page, "Write a chapter");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeVisible();
  await expect.poll(() => cancelled).toEqual(started);
});

test("the panel says why a run was refused", async ({ page }) => {
  // The real endpoint, which has no model catalog to offer here.
  await createProject(page, "Refused");
  await openAgent(page);
  await ask(page, "Hello");
  await expect(page.getByRole("alert")).toContainText(
    "No compatible Workers AI models are available",
  );
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeVisible();
});

test("agent access can be chosen in the panel and customized in settings", async ({
  page,
}) => {
  await page.goto("/settings/ai", { waitUntil: "networkidle" });
  await page.getByLabel("Edit text", { exact: true }).click();
  await page.getByRole("option", { name: "Allow", exact: true }).click();
  await expect(page.getByLabel("Agent access")).toHaveText(/Custom/);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("AI preferences saved.")).toBeVisible();

  await createProject(page, "Access");
  const server = scriptedServer([say(["Hi."])]);
  await serve(page, server);
  const sent = page.waitForRequest(
    (request) =>
      request.method() === "POST" && /\/api\/ai\//.test(request.url()),
  );
  await openAgent(page);
  await expect(page.getByLabel("Agent access")).toHaveText(/Custom/);
  await ask(page, "Hello");
  expect(
    ((await sent).postDataJSON() as { forwardedProps: object }).forwardedProps,
  ).toMatchObject({ permissions: { edit: "allow", files: "ask" } });
});

test("a run goes on without its reader, who can follow the rest later", async () => {
  // The Durable Streams Worker itself, which the runtime binds to.
  const streams = {
    fetch: ((input: string | URL, init?: RequestInit) => {
      const { pathname, search } = new URL(input);
      return fetch(
        `http://localhost:${localPorts.streams}${pathname}${search}`,
        init,
      );
    }) as Parameters<typeof runLog>[1]["fetch"],
  };
  const run = {
    threadId: crypto.randomUUID(),
    runId: crypto.randomUUID(),
    model: new ScriptedModel([
      say(["Hello", " again"], (piece) => (piece ? left.promise : undefined)),
    ]),
  };
  const left = Promise.withResolvers<void>();
  const response = streamThrough(runLog(run, streams, run.threadId), run);
  const { lastEventId, leave } = await readUntil(response, "Hello");
  await leave();

  const rest = followLog(
    runLog(
      new Request("http://localhost/", {
        headers: { "Last-Event-ID": lastEventId!, "X-Run-Id": run.runId },
      }),
      streams,
      run.threadId,
    ),
  );
  left.resolve();
  const events = await rest;
  expect(events).toContain(" again");
  expect(events).toContain("RUN_FINISHED");
  expect(events).not.toContain('"Hello"');
  expect(run.model.calls).toBe(1);
});
