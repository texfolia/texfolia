import type { Page } from "@playwright/test";

import {
  callTool,
  say,
  scriptedServer,
} from "../apps/web/src/lib/server/agent/testing.ts";
import { article, createProject, expect, openPanel, test } from "./support.ts";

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
  await openPanel(page, "Agent");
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
  await openPanel(page, "Agent");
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
  await openPanel(page, "Agent");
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
  await openPanel(page, "Agent");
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
  await openPanel(page, "Agent");
  await page.getByRole("button", { name: "Chat settings" }).click();
  await expect(page.getByLabel("Agent access")).toHaveText(/Custom/);
  await page.keyboard.press("Escape");
  await ask(page, "Hello");
  expect(
    ((await sent).postDataJSON() as { forwardedProps: object }).forwardedProps,
  ).toMatchObject({ permissions: { edit: "allow", files: "ask" } });
});

test("a message can be about files, a selection and a problem", async ({
  page,
}) => {
  const editor = await createProject(
    page,
    "Context",
    article("Old claim.\\ref{nowhere}"),
  );
  const server = scriptedServer([say(["Done."])]);
  await serve(page, server);

  await editor.getByText("Old claim.").click();
  await page.keyboard.press("ControlOrMeta+Alt+a");
  const about = page.getByRole("list", { name: "About" });
  await expect(about).toContainText("main.tex:");

  await page.keyboard.press("ControlOrMeta+Shift+m");
  await page
    .getByRole("button", { name: /^Fix with AI:/ })
    .first()
    .click();
  await expect(about.getByRole("listitem")).toHaveCount(2);

  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.click();
  await message.pressSequentially("Shorten @mai");
  await expect(page.getByRole("option", { name: "main.tex" })).toBeVisible();
  await message.press("Enter");
  await expect(message).toHaveValue("Shorten @main.tex ");
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.getByText("Done.")).toBeVisible();
  await expect(about).toHaveCount(0);
  const sent = JSON.stringify(server.model.requests[0]!.messages);
  expect(sent).toContain("Shorten @main.tex");
  expect(sent).toContain("In @main.tex, line ");
  expect(sent).toContain("the editor reports this");
});

test("replies show Markdown and math, and messages stay as typed", async ({
  page,
}) => {
  await createProject(page, "Markdown");
  const server = scriptedServer([
    say([
      "## Findings\n\n- The **claim** needs $x^",
      "2$\n\n$$\na\n+ b\n$$\n\n```latex\n\\cite{key}\n```\n\n",
      "| Source | Year |\n|---|--:|\n| [Knuth](https://example.org/) | 1984 |\n\n<b>raw</b>",
    ]),
  ]);
  await serve(page, server);
  await openPanel(page, "Agent");
  await ask(page, "Check **this**");

  const [question, reply] = [
    page.getByRole("list", { name: "Chat messages" }).locator("> li").nth(0),
    page.getByRole("list", { name: "Chat messages" }).locator("> li").nth(1),
  ];
  await expect(question).toContainText("Check **this**");
  await expect(reply.getByRole("heading", { name: "Findings" })).toBeVisible();
  await expect(reply.locator("strong")).toHaveText("claim");
  await expect(reply.locator(".katex")).toHaveCount(2);
  await expect(reply.getByRole("cell", { name: "1984" })).toBeVisible();
  await expect(reply.getByRole("link", { name: "Knuth" })).toHaveAttribute(
    "href",
    "https://example.org/",
  );
  await expect(reply).toContainText("<b>raw</b>");

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await reply.getByRole("button", { name: "Copy code" }).click();
  await expect(reply.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "\\cite{key}",
  );
});

test("the chat follows new text until its reader scrolls up", async ({
  page,
}) => {
  await createProject(page, "Scrolling");
  const paragraphs = (name: string) =>
    Array.from({ length: 40 }, (_, line) => `${name} line ${line}`).join(
      "\n\n",
    );
  const server = scriptedServer([
    say([paragraphs("First")]),
    say([paragraphs("Second")]),
    say([paragraphs("Third")]),
  ]);
  let release: (() => void) | undefined;
  let hold = false;
  await serve(page, server, async () => {
    if (hold) await new Promise<void>((resolve) => (release = resolve));
  });
  await openPanel(page, "Agent");
  await ask(page, "Begin");
  await expect(page.getByText("First line 39")).toBeInViewport();

  hold = true;
  await ask(page, "Go on");
  await expect(page.getByText("Go on")).toBeInViewport();
  await page.getByText("First line 39").hover();
  await page.mouse.wheel(0, -400);
  await expect(page.getByText("Go on")).not.toBeInViewport();
  await expect.poll(() => release).toBeDefined();
  const top = () =>
    page
      .getByText("First line 20")
      .evaluate((line) => line.getBoundingClientRect().top);
  const before = await top();
  release!();
  await expect(page.getByText("Second line 39")).toBeAttached();
  expect(await top()).toBe(before);

  // Sending a message goes back to the end.
  hold = false;
  await ask(page, "Finish");
  await expect(page.getByText("Third line 39")).toBeInViewport();
});
