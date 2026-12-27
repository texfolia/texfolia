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
