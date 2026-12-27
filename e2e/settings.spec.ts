import { createProject, expect, saved, test } from "./support.ts";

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
  await page
    .getByRole("toolbar", { name: "Project actions" })
    .getByRole("button", { name: "Settings", exact: true })
    .click();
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
    ["Monthly AI usage (USD)", "15.25"],
    ["Monthly compile time (seconds)", "7200"],
    ["Storage usage (bytes)", "1073741824"],
  ] as const;
  for (const [label, value] of limits)
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Save limits", exact: true }).click();
  await expect(
    page.getByText("Usage settings saved.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  for (const [label, value] of limits)
    await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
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
    page.getByRole("heading", { name: "Billing — Browser organization" }),
  ).toBeVisible();
  // This server has no Stripe keys.
  await expect(page.getByText("Billing is not available here.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose Team" })).toHaveCount(
    0,
  );

  await page.getByRole("link", { name: "Organizations", exact: true }).click();
  const organization = page.locator("section").filter({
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
