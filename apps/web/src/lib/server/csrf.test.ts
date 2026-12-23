import { describe, expect, test } from "bun:test";

import { crossSiteFormResponse } from "./csrf";

const site = "https://texfolia.example";
const form = "application/x-www-form-urlencoded";

function send(path: string, headers: Record<string, string>, method = "POST") {
  const url = new URL(path, site);
  return crossSiteFormResponse({
    url,
    request: new Request(url, { method, headers }),
  })?.status;
}

describe("cross-site forms", () => {
  test("are refused unless they come from this site", () => {
    expect(send("/projects", { "content-type": form, origin: site })).toBe(
      undefined,
    );
    for (const type of [
      form,
      `${form}; charset=utf-8`,
      "Multipart/Form-Data; boundary=x",
      "text/plain",
      "application/x-sveltekit-formdata",
      "text/ping",
    ])
      for (const origin of ["https://evil.example", "null"])
        for (const method of ["POST", "PUT", "PATCH", "DELETE"])
          expect(
            send("/projects", { "content-type": type, origin }, method),
          ).toBe(403);
    expect(send("/projects", { "content-type": form })).toBe(403);
    expect(send("/projects", { origin: "https://evil.example" })).toBe(403);
  });

  test("leave requests alone that a form cannot send", () => {
    const origin = "https://evil.example";
    expect(send("/mcp", { "content-type": "application/json", origin })).toBe(
      undefined,
    );
    expect(send("/projects", { origin }, "GET")).toBe(undefined);
  });

  test("are accepted from OAuth clients that are not browsers", () => {
    for (const endpoint of ["token", "revoke", "introspect"]) {
      const path = `/api/auth/oauth2/${endpoint}`;
      const client = { "content-type": form };
      expect(send(path, client)).toBe(undefined);
      expect(send(path, { ...client, cookie: "session=1" })).toBe(403);
      expect(send(path, { ...client, origin: "https://evil.example" })).toBe(
        403,
      );
      expect(send(path, { ...client, origin: "null" })).toBe(403);
      expect(send(`${path}/`, client)).toBe(403);
      expect(send(path, client, "PUT")).toBe(403);
    }
    expect(send("/api/auth/oauth2/consent", { "content-type": form })).toBe(
      403,
    );
    expect(send("/api/auth/sign-in/email", { "content-type": form })).toBe(403);
  });
});
