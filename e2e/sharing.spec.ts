import {
  article,
  createProject,
  expect,
  openPanel,
  runCommand,
  test,
} from "./support.ts";

test.beforeEach(({ account: _account }) => {});

const sentence = "A sentence to work on.";

test("a reviewer follows comments live but cannot edit", async ({
  page,
  colleague: { page: peer, email },
}) => {
  const editor = await createProject(page, "Reviewed", article(sentence));
  await peer.goto(page.url());
  await expect(peer.getByLabel("Source for main.tex")).toHaveCount(0);

  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this project" });
  await dialog.getByLabel("Collaborator email").fill(email);
  await dialog.getByLabel("Collaborator role").click();
  await page.getByRole("option", { name: "Reviewer", exact: true }).click();
  await dialog.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(dialog.getByText(email, { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await peer.goto(page.url(), { waitUntil: "networkidle" });
  await expect(peer.getByText(sentence, { exact: true })).toBeVisible();
  await expect(peer.locator('.cm-content[contenteditable="true"]')).toHaveCount(
    0,
  );
  await expect(
    peer.getByRole("button", { name: "Compile", exact: true }),
  ).toBeDisabled();
  await openPanel(peer, "Review");
  await expect(
    peer.getByText("No review items", { exact: true }),
  ).toBeVisible();

  await editor.getByText(sentence, { exact: true }).click();
  await runCommand(page, /Add review comment/);
  const note = "Check this sentence before submitting.";
  const peerNote = peer.getByText(note, { exact: true });
  await page.getByPlaceholder("Write a comment…").fill(note);
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(peerNote).toBeVisible();
  await page.getByLabel("Reply to thread").fill("I checked the wording.");
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(peer.getByText("I checked the wording.")).toBeVisible();
  await page.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(peerNote).toBeHidden();
  await page.getByText("Closed", { exact: true }).click();
  await page.getByRole("button", { name: "Reopen", exact: true }).click();
  await expect(peerNote).toBeVisible();
});

test("changing a role or removing someone takes effect while they edit", async ({
  page,
  colleague: { page: peer, email },
}) => {
  const editor = await createProject(page, "Revoked", article(sentence));
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this project" });
  const invite = async (role: string) => {
    await dialog.getByLabel("Collaborator email").fill(email);
    await dialog.getByLabel("Collaborator role").click();
    await page.getByRole("option", { name: role, exact: true }).click();
    await dialog.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(
      dialog.getByText(role.toLowerCase(), { exact: true }),
    ).toBeVisible();
  };
  await invite("Editor");

  await peer.goto(page.url());
  const peerEditor = peer.getByLabel("Source for main.tex");
  await peerEditor.locator(".cm-line").nth(2).click();
  await peer.keyboard.press("End");
  await peer.keyboard.type(" Written as an editor.");
  await expect(editor).toContainText("Written as an editor.");

  // The colleague's page stays open and its sockets connected throughout.
  await invite("Reviewer");
  await expect(peer.locator('.cm-content[contenteditable="true"]')).toHaveCount(
    0,
  );
  await expect(peer.getByText("Written as an editor.")).toBeVisible();

  await dialog.getByRole("button", { name: /^Remove\b/ }).click();
  await expect(peer.getByText("Written as an editor.")).toHaveCount(0);
});

test("a view link opens for guests until it is revoked", async ({
  page,
  browser,
  baseURL,
}) => {
  // Guests read the live text, which nothing has saved yet.
  await createProject(page, "Shared", article(sentence));
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this project" });
  await dialog.getByRole("button", { name: "Copy link" }).click();
  const output = dialog.getByLabel("New share link");
  const url = await output.inputValue();
  const guest = await browser.newContext({ baseURL });
  const guestPage = await guest.newPage();
  await guestPage.goto(url);
  await expect(guestPage.getByText("View-only access")).toBeVisible();
  await expect(guestPage).toHaveURL(new URL(page.url()).pathname);
  await expect(guestPage.getByLabel("File preview")).toContainText(sentence);

  const revoke = dialog.getByRole("button", {
    name: "Revoke View link 1",
    exact: true,
  });
  await revoke.click();
  await expect(revoke).toHaveCount(0);
  await expect(output).toHaveCount(0);
  await guestPage.goto(url);
  await expect(
    guestPage.getByRole("heading", { name: "This link no longer works" }),
  ).toBeVisible();
  await guest.close();
});
