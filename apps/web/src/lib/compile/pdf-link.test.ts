import { describe, expect, test } from "bun:test";

import { pdfLinkSeconds, signPdfLink, verifyPdfLink } from "./pdf-link";

const secret = "pdf-link-test-secret";
const projectId = "6f1c1d8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const jobId = "0b7e6d5c-4b3a-4291-8f7e-6d5c4b3a2910";
const now = Date.UTC(2026, 11, 5, 12);

async function link(overrides: { secret?: string; now?: number } = {}) {
  const signed = await signPdfLink({
    secret: overrides.secret ?? secret,
    baseURL: "https://app.texfolia.com",
    projectId,
    jobId,
    now: overrides.now ?? now,
  });
  const url = new URL(signed.url);
  return {
    signed,
    url,
    expires: url.searchParams.get("expires"),
    signature: url.searchParams.get("signature"),
  };
}

describe("signed PDF links", () => {
  test("name the build and expire after 15 minutes", async () => {
    const { signed, url, expires } = await link();
    expect(url.pathname).toBe(`/api/pdf/${projectId}/${jobId}`);
    expect(Number(expires)).toBe(now / 1000 + pdfLinkSeconds);
    expect(signed.expiresAt).toBe(
      new Date(now + pdfLinkSeconds * 1000).toISOString(),
    );
  });

  test("verify until they expire", async () => {
    const { expires, signature } = await link();
    const check = (at: number) =>
      verifyPdfLink({ secret, projectId, jobId, expires, signature, now: at });
    expect(await check(now)).toBe(true);
    expect(await check(now + pdfLinkSeconds * 1000 - 1000)).toBe(true);
    expect(await check(now + pdfLinkSeconds * 1000)).toBe(false);
  });

  test("refuse another build, project, secret or expiry", async () => {
    const { expires, signature } = await link();
    const base = { secret, projectId, jobId, expires, signature, now };
    expect(
      await verifyPdfLink({
        ...base,
        jobId: "1b7e6d5c-4b3a-4291-8f7e-6d5c4b3a2910",
      }),
    ).toBe(false);
    expect(
      await verifyPdfLink({
        ...base,
        projectId: "7f1c1d8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      }),
    ).toBe(false);
    expect(await verifyPdfLink({ ...base, secret: "other" })).toBe(false);
    expect(
      await verifyPdfLink({ ...base, expires: String(Number(expires) - 1) }),
    ).toBe(false);
  });

  test("refuse links that outlive one issued now", async () => {
    // Signed with the real key, but for an expiry further out than allowed.
    const { expires, signature } = await link({ now: now + 60_000 });
    expect(
      await verifyPdfLink({
        secret,
        projectId,
        jobId,
        expires,
        signature,
        now,
      }),
    ).toBe(false);
  });

  test("refuse malformed input without throwing", async () => {
    const { expires, signature } = await link();
    const base = { secret, projectId, jobId, expires, signature, now };
    for (const changed of [
      { signature: null },
      { signature: "short" },
      { signature: "!".repeat(43) },
      { expires: null },
      { expires: "soon" },
      { expires: "1e10" },
      { projectId: "not-a-uuid" },
    ])
      expect(await verifyPdfLink({ ...base, ...changed })).toBe(false);
  });
});
