import type { Page } from "@playwright/test";

import {
  article,
  compile,
  createProject,
  expect,
  test,
  treeMenu,
} from "./support.ts";

test.beforeEach(({ account: _account }) => {});

test("a build's PDF can be read in ranges", async ({ page }) => {
  const requested = page.waitForRequest(/\/api\/pdf\//);
  await createProject(page, "Ranges", article("One page."));
  await compile(page);
  const pdf = (await requested).url();
  const whole = await page.request.get(pdf);
  const bytes = await whole.body();
  expect(whole.status()).toBe(200);
  expect(whole.headers()).toMatchObject({
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=31536000, immutable",
    "content-length": String(bytes.length),
  });

  const part = await page.request.get(pdf, {
    headers: { Range: "bytes=5-14" },
  });
  expect(part.status()).toBe(206);
  expect(part.headers()).toMatchObject({
    "content-length": "10",
    "content-range": `bytes 5-14/${bytes.length}`,
    etag: whole.headers().etag,
  });
  expect(await part.body()).toEqual(bytes.subarray(5, 15));

  const outside = await page.request.get(pdf, {
    headers: { Range: `bytes=${bytes.length}-` },
  });
  expect(outside.status()).toBe(416);
});

/** Thirty pages, each with a word of its own. */
const book = article(
  Array.from(
    { length: 30 },
    (_, i) => `The word of this page is folio${i + 1}x.\\newpage`,
  ).join("\n"),
);

test("a long PDF scrolls, zooms, searches and selects", async ({ page }) => {
  await createProject(page, "Book", book);
  await compile(page);
  const pdfPage = (number: number) =>
    page.getByLabel(`PDF page ${number}`, { exact: true });
  const number = page.getByLabel("Page number", { exact: true });
  const width = async () => (await pdfPage(1).boundingBox())!.width;
  await expect(pdfPage(1)).toContainText("folio1x");
  await expect(number).toHaveValue("1");

  const fitted = await width();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(width).toBeGreaterThan(fitted);
  const fit = async () => {
    await page.getByRole("button", { name: "Zoom", exact: true }).click();
    await page.getByRole("menuitem", { name: "Fit width" }).click();
  };
  await fit();
  // Page sizes are rounded to whole pixels.
  await expect
    .poll(async () => Math.abs((await width()) - fitted))
    .toBeLessThan(2);

  // Browsers report a trackpad pinch as a wheel with Ctrl held.
  await pdfPage(1).hover();
  await page.keyboard.down("Control");
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, -5);
  await page.keyboard.up("Control");
  await expect.poll(width).toBeGreaterThan(fitted * 1.2);
  await fit();
  await expect
    .poll(async () => Math.abs((await width()) - fitted))
    .toBeLessThan(2);

  await pdfPage(1).hover();
  await page.mouse.wheel(0, (await pdfPage(1).boundingBox())!.height);
  await expect(number).toHaveValue("2");
  await expect(pdfPage(2)).toContainText("folio2x");
  // Pages far from view are not drawn.
  await expect(pdfPage(30)).toBeEmpty();

  await number.fill("12");
  await number.press("Enter");
  await expect(pdfPage(12)).toBeInViewport();
  await pdfPage(12).getByText("folio12x").click({ clickCount: 3 });
  expect(await page.evaluate(() => getSelection()?.toString())).toContain(
    "folio12x",
  );

  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("search", { name: "Find in PDF" });
  await find.getByLabel("Find", { exact: true }).fill("folio27x");
  await expect(find.getByRole("status")).toHaveText("1 of 1");
  await expect(number).toHaveValue("27");
  await page.keyboard.press("Escape");
  await expect(find).toBeHidden();

  // Closing find leaves the keyboard on the pages.
  await expect(page.getByRole("region", { name: "PDF pages" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(number).toHaveValue("1");
});

test("a new build keeps the reader's place", async ({ page }) => {
  const editor = await createProject(page, "Rebuilt book", book);
  await compile(page);
  const number = page.getByLabel("Page number", { exact: true });
  const page9 = page.getByLabel("PDF page 9", { exact: true });
  await page.getByRole("button", { name: "Zoom out" }).click();
  await number.fill("9");
  await number.press("Enter");
  await expect(page9).toContainText("folio9x");
  const before = await page9.boundingBox();

  await page.getByRole("tab", { name: "main.tex", exact: true }).click();
  await editor.fill(book.replace("folio9x", "revised9x"));
  // Counts the frames in which a page that shows has nothing drawn on it.
  await page.evaluate(() => {
    const view = document.querySelector('[aria-label="PDF pages"]')!;
    const seen = { blank: 0, covered: 0 };
    Object.assign(window, { seen });
    const look = () => {
      const { top, bottom } = view.getBoundingClientRect();
      const shown = [...view.querySelectorAll("[data-page-number]")].filter(
        (page) => {
          const box = page.getBoundingClientRect();
          return box.bottom > top && box.top < bottom;
        },
      );
      const drawn =
        shown.length > 0 && shown.every((page) => page.querySelector("canvas"));
      const cover = view.nextElementSibling?.querySelector("canvas");
      if (cover) seen.covered++;
      else if (!drawn) seen.blank++;
      requestAnimationFrame(look);
    };
    look();
  });
  await compile(page);
  await expect(page9).toContainText("revised9x");
  const seen = () =>
    page.evaluate(
      () => (window as unknown as { seen: Record<string, number> }).seen,
    );
  expect((await seen()).covered).toBeGreaterThan(0);
  expect((await seen()).blank).toBe(0);
  await expect(
    page.locator('[aria-label="PDF pages"] + [aria-hidden="true"]'),
  ).toHaveCount(0);
  await expect(number).toHaveValue("9");
  const after = await page9.boundingBox();
  expect(after!.y).toBeCloseTo(before!.y, 0);
  expect(after!.width).toBeCloseTo(before!.width, 0);
});

test("PDF pages follow the theme until someone chooses", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await createProject(page, "Night", article("Easy on the eyes."));
  await compile(page);
  const first = page.getByLabel("PDF page 1", { exact: true });
  await expect(first).toContainText("Easy on the eyes.");
  const dark = page.getByRole("button", { name: "Dark pages" });
  await expect(dark).toHaveAttribute("aria-pressed", "true");
  await expect(first).not.toHaveCSS("background-color", "rgb(255, 255, 255)");

  await dark.click();
  await expect(first).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.reload();
  await expect(first).toContainText("Easy on the eyes.");
  await expect(dark).toHaveAttribute("aria-pressed", "false");

  await dark.click();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(dark).toHaveAttribute("aria-pressed", "false");
});

test("a PDF that did not load can be tried again", async ({ page }) => {
  await page.route("**/api/pdf/**", (route) => route.abort());
  await createProject(page, "Offline", article("Here after all."));
  await compile(page);
  await expect(page.getByText("Could not show this PDF.")).toBeVisible();
  await page.unroute("**/api/pdf/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("PDF page 1", { exact: true })).toContainText(
    "Here after all.",
  );
});

/** Makes a view link in the share dialog, which stays open. */
async function shareLink(page: Page) {
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this project" });
  await dialog.getByRole("button", { name: "Copy link" }).click();
  return dialog.getByLabel("New share link").inputValue();
}

test("a guest follows the PDF and the files until the link is revoked", async ({
  page,
  browser,
  baseURL,
}) => {
  const editor = await createProject(page, "Followed", article("First draft."));
  const url = await shareLink(page);
  const guest = await browser.newContext({ baseURL });
  const guestPage = await guest.newPage();
  await guestPage.goto(url);
  const file = guestPage.getByRole("region", { name: "File preview" });
  const pdf = guestPage.getByLabel("PDF page 1", { exact: true });
  await expect(guestPage.getByText("No PDF yet")).toBeVisible();
  await expect(file).toContainText("First draft.");

  // The guest's page stays open throughout.
  await page.keyboard.press("Escape");
  await compile(page);
  await expect(pdf).toContainText("First draft.");
  await editor.fill(article("Second draft."));
  await expect(file).toContainText("Second draft.", { timeout: 10_000 });
  const requested = guestPage.waitForRequest(/\/api\/pdf\//);
  await compile(page);
  await expect(pdf).toContainText("Second draft.");

  const pdfUrl = (await requested).url();
  expect((await guest.request.get(pdfUrl)).status()).toBe(200);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("button", { name: "Revoke View link 1" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Revoke link" })
    .click();
  await expect(guestPage).toHaveURL(/\/login/);
  expect((await guest.request.get(pdfUrl)).status()).toBe(404);
  await guest.close();
});

test("a guest sees the PDF, images and text on a phone", async ({
  page,
  browser,
  baseURL,
}) => {
  await createProject(page, "Pocket", article("Small screen."));
  await compile(page);
  const chooser = page.waitForEvent("filechooser");
  await treeMenu(page, "main.tex", "Upload files…");
  await (
    await chooser
  ).setFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  const url = await shareLink(page);
  const guest = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  const guestPage = await guest.newPage();
  await guestPage.goto(url);
  await expect(
    guestPage.getByLabel("PDF page 1", { exact: true }),
  ).toContainText("Small screen.");

  const pick = async (name: string) => {
    await guestPage.getByLabel("File", { exact: true }).click();
    await guestPage.getByRole("option", { name, exact: true }).click();
  };
  await pick("dot.png");
  const image = guestPage.getByRole("img", { name: "dot.png" });
  await expect(image).toHaveJSProperty("naturalWidth", 1);
  await pick("main.tex");
  await expect(
    guestPage.getByRole("region", { name: "File preview" }),
  ).toContainText("Small screen.");
  expect(
    await guestPage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await guest.close();
});
