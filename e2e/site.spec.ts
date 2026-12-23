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
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Log in" })
    .click();
  await expect(page).toHaveURL("/login");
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
