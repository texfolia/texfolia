import { article, compile, createProject, expect, test } from "./support.ts";
import { promptCharge, serveWorkersAi, slowChunks } from "./workers-ai.ts";

// Covers what Texfolia does around a model: approval, resuming, stopping and
// charging. The model is a local fixture, so this says nothing about Workers AI.
test("agent edits wait for approval, runs survive a reload, and usage is charged", async ({
  page,
  account: _account,
}) => {
  await using model = await serveWorkersAi(8799);
  const editor = await createProject(
    page,
    "Assisted",
    article("Agent target."),
  );
  await compile(page);
  await page.getByRole("button", { name: "Agent", exact: true }).click();
  const chat = page.getByRole("list", { name: "Chat messages" });
  const sendButton = page.getByRole("button", { name: "Send message" });
  const send = async (prompt: string) => {
    await page.getByLabel("Message", { exact: true }).fill(prompt);
    await sendButton.click();
  };
  const lastPart = chat.getByText(new RegExp(`part ${slowChunks} `));

  await send("Revise the target sentence.");
  await expect(chat.getByText("I handled the target sentence.")).toBeVisible();
  expect(model.requests).toHaveLength(3);
  await expect(editor).toContainText("Agent target.");
  await page.reload();
  await chat.getByRole("button", { name: "Approve" }).click();
  await expect(chat.getByText("Applied", { exact: true })).toBeVisible();
  await expect(editor).toContainText("Agent revision.");
  expect(model.requests).toHaveLength(3);

  await send("Answer slowly.");
  await expect(chat.getByText(/part 2 /)).toBeVisible();
  await page.reload();
  await expect(lastPart).toBeVisible();
  await expect(chat.getByText(/part 1 part 2 /)).toHaveCount(1);
  expect(model.requests).toHaveLength(4);
  await expect(sendButton).toBeVisible();

  await send("Answer slowly again.");
  await expect(chat.getByText(/part 2 /)).toHaveCount(2);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(sendButton).toBeVisible();
  await expect.poll(() => model.cancelled).toBe(1);
  await page.reload();
  await expect(chat.getByText("Answer slowly again.")).toBeVisible();
  await expect(lastPart).toHaveCount(1);
  expect(model.requests).toHaveLength(5);

  await page
    .getByRole("navigation", { name: "Project navigation" })
    .getByRole("button", { name: /^(Worktree|main)$/ })
    .click();
  const git = page.getByRole("region", { name: "Git repository" });
  await git.getByRole("tab", { name: /^Changes\b/ }).click();
  await git.getByRole("button", { name: "Suggest message" }).click();
  await expect(git.getByPlaceholder("Describe your changes…")).toHaveValue(
    "Revise the target sentence",
  );

  await page.goto("/settings/usage");
  const charge = (prompts: number) =>
    page.getByRole("cell", {
      name: `$-${(prompts * promptCharge).toFixed(4)}`,
    });
  await expect(charge(3)).toBeVisible();
  await expect(charge(1).first()).toBeVisible();
});
