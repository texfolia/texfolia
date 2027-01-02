import { readFile } from "node:fs/promises";

import type { Page } from "@playwright/test";

import {
  article,
  compile,
  createProject,
  expect,
  fileTree,
  test,
  treeMenu,
} from "./support.ts";

test.beforeEach(({ account: _account }) => {});

function projectRow(page: Page, name: string) {
  return page
    .getByRole("list", { name: "Project cards" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
}

async function projectAction(page: Page, name: string, action: string) {
  await page
    .getByRole("button", { name: `Actions for ${name}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

test("projects and settings render before JavaScript loads", async ({
  page,
}) => {
  await createProject(page, "First paint");
  const project = page.url();
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("/projects");
  await expect(projectRow(page, "First paint")).toBeVisible();
  await page.goto("/settings/account");
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
  await page.goto(project);
  await expect(
    page.getByRole("link", { name: "Back to projects" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Command palette" }),
  ).toContainText("First paint");
  await expect(page.getByRole("button", { name: "Compile" })).toBeVisible();
});

test("projects can be renamed, trashed and restored", async ({ page }) => {
  await createProject(page, "First name");
  const open = await page.context().newPage();
  await open.goto(page.url());
  await expect(
    open.getByRole("button", { name: "Command palette" }),
  ).toContainText("First name");
  await page.getByRole("link", { name: "Back to projects" }).click();
  await projectAction(page, "First name", "Rename…");
  const rename = page.getByRole("dialog", { name: "Rename project" });
  await rename.getByLabel("Name").fill("Second name");
  await rename.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    open.getByRole("button", { name: "Command palette" }),
  ).toContainText("Second name");
  await open.close();
  await projectAction(page, "Second name", "Move to trash");
  await expect(projectRow(page, "Second name")).toBeHidden();

  await page.getByRole("link", { name: "Trash", exact: true }).click();
  const restore = page.getByRole("button", { name: "Restore", exact: true });
  await restore.click();
  await expect(restore).toBeHidden();
  await page.getByRole("link", { name: "All projects" }).click();
  await expect(projectRow(page, "Second name")).toBeVisible();
});

test("a project is copied with its files, as often as wanted", async ({
  page,
}) => {
  const source = article("Copied text");
  await createProject(page, "Original", source);
  for (const name of ["Original (Copy)", "Original (Copy 2)"]) {
    await page.goto("/projects", { waitUntil: "networkidle" });
    await projectAction(page, "Original", "Duplicate");
    await expect(page).toHaveTitle(new RegExp(name.replace(/[()]/g, "\\$&")));
    await expect(page.getByLabel("Source for main.tex")).toContainText(
      "Copied text",
    );
  }
  await page.goto("/projects", { waitUntil: "networkidle" });
  await projectAction(page, "Original (Copy)", "Rename…");
  const rename = page.getByRole("dialog", { name: "Rename project" });
  await rename.getByLabel("Name").fill("Original");
  await rename.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    rename.getByText("There is already a project named “Original”."),
  ).toBeVisible();
});

test("the trash has a project that was still being moved when it opened", async ({
  page,
}) => {
  await createProject(page, "On its way");
  await page.goto("/projects", { waitUntil: "networkidle" });

  // The trash is read before the move is saved, and answers after it.
  let opened = false;
  const read = Promise.withResolvers<void>();
  const moved = page.waitForResponse(
    (response) => response.request().method() === "POST",
  );
  await page.route("**/_serverFn/**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      await read.promise;
      await route.continue();
    } else if (!opened && decodeURIComponent(request.url()).includes("trash")) {
      opened = true;
      const response = await route.fetch();
      read.resolve();
      await (await moved).finished();
      await route.fulfill({ response });
    } else await route.continue();
  });
  await projectAction(page, "On its way", "Move to trash");
  await page.getByRole("link", { name: "Trash", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Trash", exact: true }),
  ).toBeVisible();
  await expect(projectRow(page, "On its way")).toBeVisible();
});

test("deleting a project forever asks first", async ({ page }) => {
  await createProject(page, "Keep me");
  await page.getByRole("link", { name: "Back to projects" }).click();
  await projectAction(page, "Keep me", "Move to trash");
  await page.getByRole("link", { name: "Trash", exact: true }).click();

  const project = projectRow(page, "Keep me");
  const remove = project.getByRole("button", { name: "Delete forever" });
  const question = page.getByRole("alertdialog", {
    name: "Delete Keep me forever?",
  });
  await remove.click();
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toBeHidden();
  await page.reload({ waitUntil: "networkidle" });
  await expect(project).toBeVisible();

  await projectAction(page, "Keep me", "Delete forever");
  await question.getByRole("button", { name: "Delete forever" }).click();
  await expect(page.getByText("Trash is empty")).toBeVisible();
});

test("the list layout shows tags, works in the trash and is there on load", async ({
  page,
}) => {
  await createProject(page, "Listed");
  await page.getByRole("link", { name: "Back to projects" }).click();
  await projectAction(page, "Listed", "Edit tags…");
  const tagsDialog = page.getByRole("dialog", { name: "Edit tags" });
  await tagsDialog.getByLabel("Tags").fill("thesis");
  await tagsDialog.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "List view" }).click();
  const row = page.getByRole("row").filter({ hasText: "Listed" });
  await expect(
    row.getByRole("list", { name: "Tags" }).getByRole("listitem"),
  ).toHaveText(["thesis"]);

  // The cards must not show first, not even for a moment.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('[aria-label="Project cards"]'))
        document.documentElement.dataset.cardsShown = "";
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload({ waitUntil: "networkidle" });
  await expect(row).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-cards-shown");

  await projectAction(page, "Listed", "Move to trash");
  await page.getByRole("link", { name: "Trash", exact: true }).click();
  await expect(row).toBeVisible();
  await expect(row.getByRole("link")).toHaveCount(0);
  await page.getByRole("button", { name: "Actions for Listed" }).click();
  await expect(page.getByRole("menuitem")).toHaveText([
    "Restore",
    "Delete forever",
  ]);
  await page.keyboard.press("Escape");
  await row.getByRole("button", { name: "Delete forever" }).click();
  await page.getByRole("alertdialog").getByText("Cancel").click();
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("Trash is empty")).toBeVisible();
});

test("only people who manage a project can rename or trash it", async ({
  page,
  colleague: { page: peer, email },
}) => {
  await createProject(page, "Managed");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this project" });
  await dialog.getByLabel("Collaborator email").fill(email);
  await dialog.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(dialog.getByText(email, { exact: true })).toBeVisible();

  await peer.goto("/projects", { waitUntil: "networkidle" });
  await peer.getByRole("button", { name: "Actions for Managed" }).click();
  await expect(peer.getByRole("menuitem")).toHaveText([
    "Open",
    "Edit tags…",
    "Duplicate",
    "Download ZIP",
  ]);
});

test("pointing at a project loads its code but does not open it", async ({
  page,
}) => {
  await createProject(page, "Pointed at", "% Pointed at");
  await page.goto("/projects", { waitUntil: "networkidle" });
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const link = projectRow(page, "Pointed at").getByRole("link", {
    name: "Pointed at",
  });
  await link.hover();
  await page.waitForLoadState("networkidle");
  await expect(() =>
    expect(requests.filter((url) => url.endsWith(".js"))).not.toHaveLength(0),
  ).toPass();
  expect(requests.filter((url) => url.includes("/_serverFn/"))).toEqual([]);

  await link.click();
  await expect(page.getByLabel("Source for main.tex")).toBeVisible();
  await expect(page).toHaveTitle("Pointed at | Texfolia");
});

test("an uploaded project keeps its files, and private tags filter the list", async ({
  page,
}) => {
  await createProject(page, "Untagged");
  await page.goto("/projects", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByRole("radio", { name: /Upload/ }).click();
  await dialog
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "imported.tex",
      mimeType: "text/plain",
      buffer: Buffer.from("% Imported project contents"),
    });
  await dialog.getByLabel("Project name").fill("Imported");
  await dialog
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page.getByLabel("Source for imported.tex")).toContainText(
    "% Imported project contents",
  );

  await page.getByRole("link", { name: "Back to projects" }).click();
  await projectAction(page, "Imported", "Edit tags…");
  const tagsDialog = page.getByRole("dialog", { name: "Edit tags" });
  await tagsDialog.getByLabel("Tags").fill("Research, latex, research");
  await tagsDialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(tagsDialog).toBeHidden();
  await page.reload({ waitUntil: "networkidle" });
  await expect(
    projectRow(page, "Imported")
      .getByRole("list", { name: "Tags" })
      .getByRole("listitem"),
  ).toHaveText(["latex", "research"]);

  await page.getByLabel("Filter by tag", { exact: true }).click();
  await page.getByRole("option", { name: "research", exact: true }).click();
  await expect(projectRow(page, "Untagged")).toBeHidden();
  await expect(projectRow(page, "Imported")).toBeVisible();
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(projectRow(page, "Untagged")).toBeVisible();
});

test("a compiled project shows its first page in the project list", async ({
  page,
}) => {
  await createProject(page, "Compiled", article("First page."));
  await compile(page);
  await page.getByRole("link", { name: "Back to projects" }).click();
  await expect(
    projectRow(page, "Compiled").getByRole("img", { name: "First PDF page" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "List view" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Compiled" }),
  ).toBeVisible();
});

test("project previews load near the viewport, two at a time", async ({
  page,
}) => {
  for (const name of ["One", "Two", "Three", "Four"]) {
    await createProject(page, name, article(`Project ${name}.`));
    await compile(page);
  }
  let hold = Promise.resolve();
  const requested: string[] = [];
  await page.route("**/api/pdf/**", async (route) => {
    requested.push(route.request().url());
    await hold;
    await route.continue();
  });
  const previews = page.getByRole("img", { name: "First PDF page" });

  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto("/projects", { waitUntil: "networkidle" });
  await expect(previews.first()).toBeVisible();
  expect(new Set(requested).size).toBeLessThan(4);
  await projectRow(page, "One").scrollIntoViewIfNeeded();
  await expect(previews).toHaveCount(4);

  let release = () => {};
  hold = new Promise((resolve) => (release = resolve));
  requested.length = 0;
  await page.setViewportSize({ width: 390, height: 2400 });
  await page.reload();
  await expect.poll(() => new Set(requested).size).toBe(2);
  await page.waitForTimeout(500);
  expect(new Set(requested).size).toBe(2);
  release();
  await expect(previews).toHaveCount(4);
});

test("the mobile projects drawer navigates and returns focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/projects", { waitUntil: "networkidle" });
  const menu = page.getByRole("button", { name: "Open projects navigation" });
  const drawer = page.getByRole("dialog", { name: "Projects navigation" });
  await menu.press("Enter");
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();

  await menu.click();
  await expect(
    drawer.getByRole("link", { name: "All projects", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await drawer.getByRole("link", { name: "Trash", exact: true }).click();
  await expect(drawer).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Trash", exact: true }),
  ).toBeVisible();

  await menu.click();
  await expect(drawer).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(drawer).toBeHidden();
  await expect(
    page.getByRole("navigation", { name: "Projects", exact: true }),
  ).toBeVisible();
});

test("a project comes back from its ZIP with its folders", async ({ page }) => {
  await createProject(page, "Archive me", article("Kept text."));
  await treeMenu(page, "main.tex", "New folder…");
  const folder = page.getByLabel("New folder name", { exact: true });
  await folder.fill("chapters");
  await folder.press("Enter");
  await expect(
    fileTree(page).getByRole("treeitem", { name: "chapters" }),
  ).toBeVisible();
  await page.goto("/projects", { waitUntil: "networkidle" });
  const download = page.waitForEvent("download");
  await projectAction(page, "Archive me", "Download ZIP");
  const archive = await download;
  expect(archive.suggestedFilename()).toBe("Archive me.zip");

  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByRole("radio", { name: /Upload/ }).click();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "Copy.zip",
    mimeType: "application/zip",
    buffer: await readFile(await archive.path()),
  });
  await expect(dialog.getByLabel("Project name")).toHaveValue("Copy");
  await dialog
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page.getByLabel("Source for main.tex")).toContainText(
    "Kept text.",
  );
  await expect(
    fileTree(page).getByRole("treeitem", { name: "chapters" }),
  ).toBeVisible();
});
