import { expect, test } from "bun:test";

import {
  createCspNonce,
  cspNonceHeader,
  needsCspNonce,
  withSecurityHeaders,
} from "./security-headers";

test("security headers preserve redirects and separate session cookies", () => {
  const response = Response.redirect(
    "https://github.com/login/oauth/authorize",
  );
  const secured = withSecurityHeaders({
    response,
    nonce: "test-nonce",
    url: "https://www.texfolia.com/api/auth/callback/github",
  });

  expect(secured.status).toBe(302);
  expect(secured.headers.get("Location")).toBe(
    "https://github.com/login/oauth/authorize",
  );
  expect(secured.headers.get("Content-Security-Policy")).toContain(
    "connect-src 'self' wss://www.texfolia.com blob:",
  );

  const headers = new Headers({ "Cache-Control": "no-store" });
  headers.append("Set-Cookie", "session=one; HttpOnly; Secure");
  headers.append("Set-Cookie", "state=two; HttpOnly; Secure");
  const authenticated = withSecurityHeaders({
    response: new Response(null, { headers }),
    nonce: "test-nonce",
    url: "https://www.texfolia.com/api/auth/get-session",
  });

  expect(authenticated.headers.getSetCookie()).toEqual(headers.getSetCookie());
  expect(authenticated.headers.get("Cache-Control")).toBe("no-store");

  const share = withSecurityHeaders({
    response: new Response(null, {
      status: 303,
      headers: {
        Location: "/project/123",
        "Referrer-Policy": "no-referrer",
      },
    }),
    nonce: "test-nonce",
    url: "https://www.texfolia.com/share/token",
  });

  expect(share.headers.get("Referrer-Policy")).toBe("no-referrer");
});

test("API, errors, and PDF streams retain their body, status, and headers", async () => {
  for (const status of [200, 401, 404, 500]) {
    const stream = new TransformStream<Uint8Array, Uint8Array>();
    const response = new Response(stream.readable, {
      status,
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "no-store",
      },
    });
    const secured = withSecurityHeaders({
      response,
      nonce: "test-nonce",
      url: "https://www.texfolia.com/api/compile/project/pdf",
    });

    expect(secured.body).toBe(response.body);
    expect(secured.status).toBe(status);
    expect(secured.headers.get("Content-Type")).toBe("application/pdf");
    expect(secured.headers.get("Cache-Control")).toBe("no-store");
    expect(secured.headers.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    expect(secured.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(secured.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(secured.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );

    const writer = stream.writable.getWriter();
    const body = secured.text();
    await writer.write(new TextEncoder().encode("PDF stream"));
    await writer.close();

    expect(await body).toBe("PDF stream");
  }
});

test("development keeps Vite scripts working and retains baseline headers", () => {
  const response = withSecurityHeaders({
    response: new Response("development"),
    nonce: "test-nonce",
    url: "http://localhost:3000",
    development: true,
  });

  expect(response.headers.has("Content-Security-Policy")).toBe(false);
  expect(response.headers.has("Strict-Transport-Security")).toBe(false);
  expect(response.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
});

test("only page requests get a nonce, and a client-supplied one is replaced", () => {
  const request = (path: string, headers?: HeadersInit) =>
    new Request(`https://www.texfolia.com${path}`, { headers });

  expect(needsCspNonce(request("/projects"))).toBe(true);
  expect(needsCspNonce(request("/"))).toBe(true);
  expect(needsCspNonce(request("/api/projects/p/metadata"))).toBe(false);
  expect(needsCspNonce(request("/_serverFn/abc"))).toBe(false);
  // An unknown API path can still render the 404 page, so a forged nonce
  // header always takes the slow path that overwrites it.
  expect(
    needsCspNonce(request("/api/missing", { [cspNonceHeader]: "forged" })),
  ).toBe(true);
  expect(createCspNonce()).not.toBe(createCspNonce());
});

test("pages get the nonce policy; data responses a cached one without it", () => {
  const page = withSecurityHeaders({
    response: new Response("<!doctype html>", {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    }),
    nonce: "page-nonce",
    url: "https://www.texfolia.com/projects",
  });

  expect(page.headers.get("Content-Security-Policy")).toContain(
    "script-src 'self' 'nonce-page-nonce' 'wasm-unsafe-eval'",
  );

  const json = () =>
    withSecurityHeaders({
      response: Response.json({ ok: true }),
      url: "https://www.texfolia.com/api/projects/p/metadata",
    }).headers.get("Content-Security-Policy");
  const policy = json();

  expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(policy).not.toContain("nonce-");
  expect(policy).toContain("connect-src 'self' wss://www.texfolia.com blob:");
  expect(json()).toBe(policy);

  // A page rendered on a data path has no nonce to allow, so none is.
  const missing = withSecurityHeaders({
    response: new Response("<!doctype html>", {
      headers: { "Content-Type": "text/html" },
    }),
    url: "https://www.texfolia.com/api/missing",
  });

  expect(missing.headers.get("Content-Security-Policy")).not.toContain(
    "nonce-",
  );
});

test("headers are set in place, or on a copy when they are immutable", async () => {
  const response = Response.json({ ok: true });
  const secured = withSecurityHeaders({
    response,
    url: "https://www.texfolia.com/api/x",
  });

  expect(secured).toBe(response);

  // Like a Response passed through from fetch(), whose headers are immutable
  // in Workers.
  const upstream = Response.redirect("https://www.texfolia.com/next");
  const immutable = new Headers(upstream.headers);
  immutable.set = () => {
    throw new TypeError("Can't modify immutable headers.");
  };
  Object.defineProperty(upstream, "headers", { value: immutable });
  const copy = withSecurityHeaders({
    response: upstream,
    url: "https://www.texfolia.com/api/x",
  });

  expect(copy).not.toBe(upstream);
  expect(copy.status).toBe(302);
  expect(copy.headers.get("X-Content-Type-Options")).toBe("nosniff");
});
