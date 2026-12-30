import type { Locator, Page } from "@playwright/test";

import { createProject, expect, fileTree, test } from "./support.ts";

test.beforeEach(({ account: _account }) => {});

function controls(page: Page, side: "Left" | "Right") {
  return page.getByRole("group", { name: side + " sidebar panels" });
}

function toggle(group: Locator, name: string) {
  return group.getByRole("button", { name, exact: true });
}

test("each sidebar remembers its selection independently", async ({ page }) => {
  const editor = await createProject(page, "Two sidebars");
  const left = controls(page, "Left");
  const right = controls(page, "Right");
  const project = toggle(left, "Project");
  const search = toggle(left, "Search");
  const agent = toggle(right, "Agent");
  await expect(project).toHaveAttribute("aria-pressed", "true");
  await agent.click();
  await project.focus();
  await page.keyboard.press("ArrowRight");
  await expect(search).toBeFocused();
  await expect(fileTree(page)).toBeVisible();
  await page.keyboard.press("Space");
  const query = page.getByRole("searchbox", { name: "Search query" });
  await query.fill("abstract");
  await expect(fileTree(page)).toBeHidden();
  await expect(agent).toHaveAttribute("aria-pressed", "true");
  await search.click();
  await expect(query).toBeHidden();
  await expect(editor).toBeVisible();
  await expect(agent).toHaveAttribute("aria-pressed", "true");
  await search.click();
  await expect(query).toHaveValue("abstract");
  await agent.click();
  await page.reload();
  await expect(query).toBeVisible();
  await expect(search).toHaveAttribute("aria-pressed", "true");
  await expect(agent).toHaveAttribute("aria-pressed", "false");
});

test("a tool keeps its search when moved through the dock and both sidebars", async ({
  page,
}) => {
  const editor = await createProject(page, "Move panels");
  const left = controls(page, "Left");
  const right = controls(page, "Right");
  const search = toggle(left, "Search");
  const query = page.getByRole("searchbox", { name: "Search query" });
  const dock = page.getByRole("region", { name: "Workspace dock" });
  await search.click();
  await query.fill("section");
  await search.dragTo(dock);
  const tab = dock.getByRole("tab", { name: "Search", exact: true });
  await expect(tab).toBeVisible();
  await expect(search).toHaveCount(0);
  await expect(query).toHaveValue("section");
  await tab.dragTo(toggle(right, "Chats"), { targetPosition: { x: 2, y: 8 } });
  await expect(tab).toHaveCount(0);
  await expect(right.getByRole("button").first()).toHaveAccessibleName(
    "Search",
  );
  await expect(query).toHaveValue("section");
  await expect(editor).toBeVisible();
  await toggle(right, "Search").dragTo(
    page.getByLabel("Left sidebar", { exact: true }),
  );
  await expect(search).toHaveAttribute("aria-pressed", "true");
  await expect(query).toHaveValue("section");
  await search.dragTo(toggle(left, "Project"), {
    targetPosition: { x: 2, y: 8 },
  });
  await page.reload();
  await expect(left.getByRole("button").first()).toHaveAccessibleName("Search");
  await expect(editor).toBeVisible();
});

test("dragging a sidebar boundary resizes, collapses and reopens it", async ({
  page,
}) => {
  await createProject(page, "Resize");
  const handle = page.getByRole("separator", { name: "Resize left sidebar" });
  const project = toggle(controls(page, "Left"), "Project");
  const boundary = async () => (await handle.boundingBox())!.x;
  const drag = async (x: number) => {
    const box = (await handle.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.up();
  };
  const start = await boundary();
  await drag(start + 65);
  await expect.poll(boundary).toBeGreaterThan(start + 40);
  const resized = await boundary();
  await project.click();
  await page.reload();
  await expect(project).toHaveAttribute("aria-pressed", "false");
  await project.click();
  await expect.poll(boundary).toBeCloseTo(resized, 0);
  await drag(1);
  await expect(project).toHaveAttribute("aria-pressed", "false");
  await drag(start);
  await expect(project).toHaveAttribute("aria-pressed", "true");
  await expect(fileTree(page)).toBeVisible();
});

test("only tools preview a footer insertion and Escape leaves the layout alone", async ({
  page,
}) => {
  const editor = await createProject(page, "Preview");
  const left = controls(page, "Left");
  const right = controls(page, "Right");
  const search = toggle(left, "Search");
  const chats = toggle(right, "Chats");
  const preview = right.locator("[data-insertion-preview]");
  await search.hover();
  await page.mouse.down();
  await chats.hover({ position: { x: 3, y: 9 } });
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect(search).toBeVisible();
  await expect(toggle(right, "Search")).toHaveCount(0);
  const file = page.getByRole("tab", { name: "main.tex", exact: true });
  await file.hover();
  await page.mouse.down();
  await chats.hover();
  await expect(preview).toHaveCount(0);
  await page.mouse.up();
  await expect(file).toBeVisible();
  await expect(editor).toBeVisible();
});

test("a tool's icon has a menu that moves it, from the keyboard too", async ({
  page,
}) => {
  await createProject(page, "Move by menu");
  const left = controls(page, "Left");
  const right = controls(page, "Right");
  await toggle(left, "Search").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to right sidebar" }).click();
  await expect(toggle(right, "Search")).toHaveAttribute("aria-pressed", "true");
  await toggle(right, "Search").focus();
  await page.keyboard.press("Shift+F10");
  await page
    .getByRole("menuitem", { name: "Move to left sidebar" })
    .press("Enter");
  await expect(toggle(left, "Search")).toHaveAttribute("aria-pressed", "true");
  await expect(right.getByRole("button")).toHaveCount(2);
});

test("a split tool can return to the sidebar without restarting the editor", async ({
  page,
}) => {
  const editor = await createProject(page, "Keep the editor");
  const initial = await editor.innerText();
  await editor.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("Undo this change");
  await expect(editor).toContainText("Undo this change");
  const left = controls(page, "Left");
  const dock = page.getByRole("region", { name: "Workspace dock" });
  const { width } = (await dock.boundingBox())!;
  await toggle(left, "Search").dragTo(dock, {
    targetPosition: { x: width - 40, y: 140 },
  });
  await expect(
    dock.getByRole("tab", { name: "Search", exact: true }),
  ).toBeVisible();
  await expect(editor).toBeVisible();
  await expect(
    page.getByRole("separator", { name: "Resize columns" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Move Search", exact: true })
    .press("Enter");
  await page
    .getByRole("menuitem", { name: "Move to left sidebar" })
    .press("Enter");
  await expect(toggle(left, "Search")).toHaveAttribute("aria-pressed", "true");
  await expect(editor).toBeVisible();
  await editor.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => editor.innerText()).toBe(initial);
});

test("an empty sidebar accepts a drop and restores its moved tool", async ({
  page,
}) => {
  await createProject(page, "Empty side");
  const right = controls(page, "Right");
  const left = controls(page, "Left");
  const project = toggle(left, "Project");
  for (const id of ["Chats", "Agent"]) {
    await toggle(right, id).dragTo(project, { targetPosition: { x: 2, y: 8 } });
  }
  await expect(right.getByRole("button")).toHaveCount(0);
  await toggle(left, "Outline").dragTo(right);
  await expect(toggle(right, "Outline")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const resize = page.getByRole("separator", { name: "Resize right sidebar" });
  await resize.press("Enter");
  await expect(toggle(right, "Outline")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.reload();
  await expect(toggle(right, "Outline")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await resize.press("Enter");
  await expect(page.getByRole("tree", { name: "Outline" })).toBeVisible();
});

test("Problems and Output follow their panel and can return to the bottom", async ({
  page,
}) => {
  await createProject(page, "Diagnostics");
  await page.getByRole("button", { name: "Problems", exact: true }).click();
  const move = page.getByRole("button", { name: "Move Problems & Output" });
  await move.click();
  await page.getByRole("menuitem", { name: "Move to right sidebar" }).click();
  const right = controls(page, "Right");
  const moved = toggle(right, "Problems & Output");
  await expect(moved).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: "Output", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Problems and output" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "Output", selected: true }),
  ).toBeVisible();
  await moved.click();
  await page.getByRole("button", { name: "Problems", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: /^Problems/, selected: true }),
  ).toBeVisible();
  await moved.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to bottom" }).click();
  await expect(moved).toHaveCount(0);
  await expect(
    page.getByRole("separator", { name: "Resize bottom panel" }),
  ).toBeVisible();
});

test("the workspace remains usable when browser storage is blocked", async ({
  page,
}) => {
  const editor = await createProject(page, "Storage unavailable");
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });
  await page.reload();
  // The server renders the buttons, which do nothing until the page hydrates.
  await expect(editor).toBeVisible();
  const search = toggle(controls(page, "Left"), "Search");
  await search.click();
  await expect(
    page.getByRole("searchbox", { name: "Search query" }),
  ).toBeVisible();
  await search.click();
  await expect(search).toHaveAttribute("aria-pressed", "false");
});
