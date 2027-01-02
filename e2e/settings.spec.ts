import { createProject, expect, menuCommand, saved, test } from "./support.ts";

test.beforeEach(({ account: _account }) => {});

test("a chosen theme previews, persists and stays out of the marketing pages", async ({
  page,
}) => {
  const html = page.locator("html");
  await page.goto("/settings/appearance", { waitUntil: "networkidle" });
  await saved(page, () =>
    page
      .getByRole("radiogroup", { name: "Color scheme" })
      .getByRole("radio", { name: "Dark", exact: true })
      .click(),
  );
  const darkTheme = page.getByRole("combobox", {
    name: "Dark theme",
    exact: true,
  });
  await darkTheme.click();
  await page.getByLabel("Search dark themes", { exact: true }).fill("Midnight");
  await saved(page, () =>
    page.getByRole("option", { name: "Midnight", exact: true }).click(),
  );
  await page.reload({ waitUntil: "networkidle" });
  await expect(darkTheme).toHaveText("Midnight");

  await darkTheme.click();
  await page.getByRole("option", { name: "Dracula", exact: true }).hover();
  await expect(html).toHaveAttribute("data-theme", "dracula/dark");
  await page.keyboard.press("Escape");
  await expect(html).toHaveAttribute("data-theme", "midnight/dark");

  await page.goto("/pricing", { waitUntil: "networkidle" });
  await expect(html).not.toHaveAttribute("data-theme");
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Projects" })
    .click();
  await expect(html).toHaveAttribute("data-theme", "midnight/dark");
  await page.goBack();
  await expect(html).not.toHaveAttribute("data-theme");
  await page.goForward();
  await expect(html).toHaveAttribute("data-theme", "midnight/dark");

  await createProject(page, "Themed project");
  await expect(page.locator(".cm-editor")).toHaveCSS(
    "background-color",
    "rgb(16, 21, 35)",
  );
  await menuCommand(page, "File", "Settings");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("tab", { name: "Appearance", exact: true }).click();
  await expect(settings.getByLabel("Dark theme", { exact: true })).toHaveText(
    "Midnight",
  );
});

test("pages load the theme catalog only where a theme is chosen", async ({
  page,
}) => {
  const catalogScripts = () =>
    page.evaluate(async () => {
      const urls = performance
        .getEntriesByType("resource")
        .map(({ name }) => name)
        .filter((name) => name.endsWith(".js"));
      const loaded = await Promise.all(
        urls.map(async (url) => (await fetch(url)).text()),
      );
      return loaded.filter((code) => code.includes("Dracula")).length;
    });

  await page.goto("/projects", { waitUntil: "networkidle" });
  expect(await catalogScripts()).toBe(0);
  await page.goto("/settings/appearance", { waitUntil: "networkidle" });
  expect(await catalogScripts()).toBeGreaterThan(0);
});

test("preferences, profile and usage limits persist", async ({ page }) => {
  await page.goto("/settings/preferences", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Compile", exact: true }).click();
  const compileOnSave = page.getByRole("switch", { name: "Compile on save" });
  const enabled = await compileOnSave.isChecked();
  await saved(page, () =>
    page.getByText("Compile on save", { exact: true }).click(),
  );
  await page.reload({ waitUntil: "networkidle" });
  await expect(compileOnSave).toBeChecked({ checked: !enabled });

  await page.getByRole("link", { name: "Account", exact: true }).click();
  const displayName = page.getByLabel("Display name");
  await displayName.fill("Browser test");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await expect(displayName).toHaveValue("Browser test");

  await page.getByRole("link", { name: "Connections", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Connect GitHub", exact: true }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Usage", exact: true }).click();
  const limits = [
    ["AI per month", "15.25"],
    ["Compile time per month", "2.5"],
    ["Storage", "0.5"],
  ] as const;
  for (const [label, value] of limits)
    await page.getByRole("spinbutton", { name: label }).fill(value);
  await page.getByRole("button", { name: "Save limits", exact: true }).click();
  await expect(page.getByText("Limits saved.", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /^Compile time/ })).toContainText(
    "of 2 hr 30 min",
  );
  await page.reload();
  for (const [label, value] of limits)
    await expect(page.getByRole("spinbutton", { name: label })).toHaveValue(
      value,
    );
});

test("each usage meter opens what used it", async ({ page }) => {
  await page.goto("/settings/usage", { waitUntil: "networkidle" });
  const ai = page.getByRole("tab", { name: /^AI/ });
  await expect(ai).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("link", { name: "Add credit" })).toBeVisible();

  await ai.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /^Compile time/ })).toBeFocused();
  await page.getByRole("tab", { name: /^Storage/ }).click();
  await expect(page).toHaveURL(/meter=storage/);

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(
    /^texfolia-usage-\d{4}-\d{2}\.csv$/,
  );
});

test("settings have their own sidebar, which leads back to the projects", async ({
  page,
}) => {
  await page.goto("/projects", { waitUntil: "networkidle" });
  const projects = page.getByRole("navigation", {
    name: "Projects",
    exact: true,
  });
  const settings = page.getByRole("navigation", {
    name: "Settings",
    exact: true,
  });
  await projects.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(settings).toBeVisible();
  await expect(projects).toHaveCount(0);
  await expect(
    settings.getByRole("link", { name: "Account", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await settings.getByLabel("Search settings").fill("vim");
  await expect(settings.getByRole("link")).toHaveText([
    "Back to projects",
    "Editor",
  ]);
  await settings.getByRole("link", { name: "Editor" }).click();
  await expect(page.getByRole("heading", { name: "Editor" })).toBeVisible();

  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole("button", { name: "Open settings navigation" }).click();
  const drawer = page.getByRole("dialog", { name: "Settings navigation" });
  await drawer.getByRole("link", { name: "Billing", exact: true }).click();
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/billing/);

  await page.getByRole("button", { name: "Open settings navigation" }).click();
  await drawer.getByRole("link", { name: "Back to projects" }).click();
  await expect(
    page.getByRole("heading", { name: "Projects", exact: true }),
  ).toBeVisible();
});

test("a new organization opens its billing and can add and delete teams", async ({
  page,
}) => {
  await page.goto("/settings/preferences", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Organizations", exact: true }).click();
  await page
    .getByRole("link", { name: "New organization", exact: true })
    .click();
  await page
    .getByLabel("Organization name", { exact: true })
    .fill("Browser organization");
  await page
    .getByLabel("Slug", { exact: true })
    .fill(`browser-${crypto.randomUUID()}`);
  await page
    .getByRole("button", { name: "Create organization", exact: true })
    .click();
  await expect(page).toHaveURL(/\/settings\/billing\?organizationId=/);
  await expect(
    page.getByRole("combobox", { name: "Organization", exact: true }),
  ).toContainText("Browser organization");
  // This server has no Stripe keys.
  await expect(page.getByText("Billing is not available here.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Upgrade to Team" }),
  ).toHaveCount(0);

  await page.getByRole("link", { name: "Organizations", exact: true }).click();
  const organization = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", {
      level: 2,
      name: "Browser organization",
      exact: true,
    }),
  });
  await organization
    .getByLabel("Team name", { exact: true })
    .fill("Proofreading");
  await organization
    .getByRole("button", { name: "Create team", exact: true })
    .click();
  const team = organization.getByRole("heading", {
    name: "Proofreading",
    exact: true,
  });
  await expect(team).toBeVisible();

  const remove = team
    .locator("..")
    .getByRole("button", { name: "Delete team" });
  await remove.click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Delete the team Proofreading?");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(team).toBeVisible();
  await remove.click();
  await question.getByRole("button", { name: "Delete team" }).click();
  await expect(team).toBeHidden();

  await organization.getByRole("button", { name: "Leave" }).click();
  await expect(question).toContainText("Leave Browser organization?");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(organization).toBeVisible();
});
