import { expect, requestCode, test } from "./support.ts";

test("desktop navigation works from the keyboard", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const nav = page.getByRole("navigation", { name: "Main" });
  const product = nav.getByRole("button", { name: "Product" });
  const solutions = nav.getByRole("button", { name: "Solutions" });
  await product.press("ArrowRight");
  await expect(solutions).toBeFocused();
  await solutions.press("ArrowDown");
  const research = nav.getByRole("link", { name: /^Research/ });
  await expect(research).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(research).toBeHidden();
  await expect(solutions).toBeFocused();

  await nav.getByRole("button", { name: "Resources" }).press("ArrowDown");
  await expect(nav.getByRole("link", { name: /^Docs/ })).toHaveAttribute(
    "href",
    "https://docs.texfolia.com/",
  );
  await page.keyboard.press("Escape");
  const pricing = nav.getByRole("link", { name: "Pricing" });
  await pricing.click();
  await expect(page).toHaveURL("/pricing");
  await expect(pricing).toHaveAttribute("aria-current", "page");
  await page.getByRole("banner").getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL("/login");
});

test("the Product menu highlights what is under the pointer and stays still", async ({
  page,
}) => {
  await page.goto("/pricing", { waitUntil: "networkidle" });
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("button", { name: "Product" }).hover();
  const editor = nav.getByRole("link", { name: /^Editor/ });
  await expect(editor).toBeVisible();
  // The tab and the link under the pointer are raised in the same way.
  const appearance = (element: Element) => {
    const { border, backgroundColor, boxShadow } = getComputedStyle(element);
    return { border, backgroundColor, boxShadow };
  };
  const indicator = nav.locator('[data-slot="navigation-menu-indicator"]');
  await expect(indicator).toHaveCSS("opacity", "1");
  const raised = await indicator.evaluate(appearance);
  expect(raised.boxShadow).not.toBe("none");
  const clear = "rgba(0, 0, 0, 0)";
  const layout = (element: HTMLElement) => [
    element.offsetLeft,
    element.offsetTop,
    element.offsetWidth,
    element.offsetHeight,
  ];
  const position = await editor.evaluate(layout);
  await expect(editor).toHaveCSS("background-color", clear);
  await editor.hover();
  await expect.poll(() => editor.evaluate(appearance)).toEqual(raised);
  expect(await editor.evaluate(layout)).toEqual(position);
  const git = nav.getByRole("link", { name: /^Git / });
  await git.hover();
  await expect(editor).toHaveCSS("background-color", clear);
  await expect.poll(() => git.evaluate(appearance)).toEqual(raised);
  await git.click();
  await expect(page).toHaveURL("/#git");
  await expect(page.locator("#git")).toBeInViewport();
});

test("the home page has a section for every link to it", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Where researchers and agents write together.",
    }),
  ).toBeVisible();
  for (const id of [
    "workspace",
    "collaboration",
    "agent",
    "compiler",
    "git",
    "developers",
  ]) {
    await expect(page.locator(`section#${id}`)).toHaveCount(1);
  }
});

test("the home page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto("/", { waitUntil: "networkidle" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
});

test("the pricing page follows the chosen interval to checkout", async ({
  page,
}) => {
  await page.goto("/pricing", { waitUntil: "networkidle" });
  const main = page.getByRole("main");
  const pro = page.getByRole("region", { name: "Pro", exact: true });
  const team = page.getByRole("region", { name: "Team", exact: true });
  const annually = { name: "Billed annually" };
  await expect(pro.getByRole("switch", annually)).toBeChecked();
  await expect(pro).toContainText("$12/month");
  await expect(team).toContainText("$16/user/month");

  // One switch sets how both plans are paid.
  await pro.getByRole("switch", annually).click();
  await expect(team.getByRole("switch", annually)).not.toBeChecked();
  await expect(pro).toContainText("$15/month");
  await expect(team).toContainText("$20/user/month");
  for (const [name, path] of [
    ["Upgrade to Pro", "/settings/billing"],
    ["Create team", "/settings/organizations"],
  ] as const)
    for (const link of await main.getByRole("link", { name }).all())
      await expect(link).toHaveAttribute("href", `${path}?interval=month`);
});

test("a phone compares one plan at a time", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto("/pricing", { waitUntil: "networkidle" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  const comparison = page.getByRole("region", { name: "Compare plans" });
  const roles = comparison.getByRole("row", { name: /^Roles and teams/ });
  await expect(roles).toContainText("No");
  await roles.evaluate((row) => row.scrollIntoView({ block: "center" }));
  await comparison.getByRole("combobox", { name: "Plan" }).click();
  await page.getByRole("option", { name: "Team" }).click();
  await expect(roles).toContainText("Yes");
});

test("the footer has one set of legal links", async ({ page }) => {
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  for (const [name, link] of [
    ["Product", "Editor"],
    ["Developers", "Documentation"],
    ["Open source", "@texfolia/latex"],
    ["Account & legal", "Sign in"],
  ] as const) {
    const column = footer.getByRole("navigation", { name });
    await expect(
      column.getByRole("link", { name: link, exact: true }),
    ).toBeVisible();
  }
  for (const name of ["Privacy", "Security", "Terms"]) {
    await expect(footer.getByRole("link", { name, exact: true })).toHaveCount(
      1,
    );
  }
  await expect(footer.locator('a[href*="github.com"]')).toHaveCount(0);
});

test("the mobile menu closes after following a link", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto("/pricing", { waitUntil: "networkidle" });
  const menu = page.getByRole("button", { name: "Navigation menu" });
  const nav = page.getByRole("navigation", { name: "Mobile" });
  for (const [name, url] of [
    ["Reports", "/#collaboration"],
    ["Editor", "/#workspace"],
  ] as const) {
    await menu.click();
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(nav).toBeHidden();
  }
});

test("login shows all sign-in options before JavaScript loads", async ({
  page,
}) => {
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("/login");
  for (const name of [
    "GitHub",
    "GitLab",
    "Google",
    "Microsoft",
    "Continue with email",
  ]) {
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toBeVisible();
    await expect(button).toBeEnabled();
  }
});

test("a missing provider is reported only when selected", async ({ page }) => {
  await page.route("**/sign-in/social", (route) =>
    route.fulfill({
      status: 404,
      json: { code: "PROVIDER_NOT_FOUND", message: "Provider not found" },
    }),
  );
  await page.goto("/login", { waitUntil: "networkidle" });
  const github = page.getByRole("button", { name: "GitHub", exact: true });
  const error = page.getByText(/GitHub sign-in isn’t configured/);
  await expect(error).toBeHidden();
  await github.click();
  await expect(error).toBeVisible();
  await expect(github).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Continue with email" }),
  ).toBeEnabled();
});

test("consent and invitation pages render before JavaScript loads", async ({
  page,
  account: _account,
}) => {
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("/consent?client_name=Example");
  await expect(
    page.getByRole("heading", { name: "Authorize Example" }),
  ).toBeVisible();
  await page.goto(`/accept-invitation/${crypto.randomUUID()}`);
  await expect(
    page.getByRole("button", { name: "Accept invitation" }),
  ).toBeVisible();
});

test("email sign-in returns to the protected page, and sign-out ends the session", async ({
  page,
}) => {
  await page.goto("/projects?view=trash", { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/login\?redirectTo=/);
  const session = async () =>
    (await page.request.get("/api/auth/get-session")).json();
  expect(await session()).toBeNull();

  const code = await requestCode(async () => {
    await page
      .getByLabel("Email", { exact: true })
      .fill(`e2e-${crypto.randomUUID()}@example.com`);
    await page.getByRole("button", { name: "Continue with email" }).click();
    await page.getByLabel("Verification code").waitFor();
  });
  await page.getByLabel("Verification code").fill(code);
  await expect(page).toHaveURL("/projects?view=trash");
  await expect(
    page.getByRole("heading", { name: "Trash", exact: true }),
  ).toBeVisible();
  // The menu opens once the page has hydrated.
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: /@example\.com$/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");
  expect(await session()).toBeNull();
});
