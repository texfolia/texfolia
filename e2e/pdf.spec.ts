import { article, compile, createProject, expect, test } from "./support.ts";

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
  await page.getByRole("button", { name: "Fit width" }).click();
  // Page sizes are rounded to whole pixels.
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
  await compile(page);
  await expect(page9).toContainText("revised9x");
  await expect(number).toHaveValue("9");
  const after = await page9.boundingBox();
  expect(after!.y).toBeCloseTo(before!.y, 0);
  expect(after!.width).toBeCloseTo(before!.width, 0);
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
