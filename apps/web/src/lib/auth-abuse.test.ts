import { afterEach, expect, mock, spyOn, test } from "bun:test";
import assert from "node:assert/strict";

import { createDb } from "@texfolia/db";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

import type { EmailMessage } from "#/lib/email/delivery";
import { verifyEmailEmail } from "#/lib/email/messages";

import { createAuth } from "./auth";

let clientId = 0;
let outbox: EmailMessage[] = [];

void mock.module("cloudflare:workers", () => ({
  env: {
    EMAIL_FROM: "noreply@texfolia.com",
    EMAIL: {
      async send({ from: _from, ...message }: EmailMessage & { from: string }) {
        outbox.push(message);
      },
    },
  },
}));

function productionOptions(
  hostnames: string | null = "localhost, www.texfolia.com",
  overrides: Record<string, string> = {},
) {
  const env = {
    BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "auth-abuse-test-secret-at-least-32-characters",
    STRIPE_SECRET_KEY: "sk_test_auth_abuse",
    TURNSTILE_SECRET: "turnstile-test-secret",
    TURNSTILE_HOSTNAMES: hostnames ?? "",
    GITHUB_CLIENT_ID: "test-github",
    GITHUB_CLIENT_SECRET: "test-github-secret",
    GOOGLE_CLIENT_ID: "test-google",
    GOOGLE_CLIENT_SECRET: "test-google-secret",
    GITLAB_CLIENT_ID: "test-gitlab",
    GITLAB_CLIENT_SECRET: "test-gitlab-secret",
    MICROSOFT_CLIENT_ID: "test-microsoft",
    MICROSOFT_CLIENT_SECRET: "test-microsoft-secret",
    ...overrides,
  };
  const previous = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, env);
  if (hostnames === null)
    Reflect.deleteProperty(process.env, "TURNSTILE_HOSTNAMES");
  try {
    // Construct the production config without opening a Postgres connection.
    return createAuth(createDb("postgres://unused:unused@localhost/unused"))
      .options;
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function createTestAuth(
  hostnames?: string | null,
  overrides?: Record<string, string>,
) {
  const options = productionOptions(hostnames, overrides);
  const emails: EmailMessage[] = [];
  const database = {
    user: [],
    session: [],
    account: [],
    verification: [],
    rateLimit: [],
  };
  const stripePlugin = options.plugins.find((plugin) => plugin.id === "stripe");
  assert(stripePlugin && "options" in stripePlugin);
  assert("stripeClient" in stripePlugin.options);
  const stripeClient = stripePlugin.options.stripeClient;
  const customerSearch = spyOn(
    stripeClient.customers,
    "search",
  ).mockImplementation(() => {
    throw new Error("Unexpected Stripe customer search");
  });
  const customerList = spyOn(stripeClient.customers, "list").mockImplementation(
    () => {
      throw new Error("Unexpected Stripe customer list");
    },
  );
  const customerCreate = spyOn(
    stripeClient.customers,
    "create",
  ).mockImplementation(async () => {
    throw new Error("Unexpected Stripe customer creation");
  });
  const auth = betterAuth({
    ...options,
    // The MCP OAuth plugins attach to one instance only, and these tests use
    // none of their tables.
    plugins: options.plugins.filter(
      (plugin) => !["jwt", "oauth-provider", "cimd"].includes(plugin.id),
    ),
    secret: "auth-abuse-integration-test-secret-at-least-32-characters",
    database: memoryAdapter(database),
    logger: { disabled: true },
    emailVerification: {
      ...options.emailVerification,
      async sendVerificationEmail({ user, url }) {
        emails.push(verifyEmailEmail({ to: user.email, url }));
      },
    },
  });
  outbox = emails;
  const ip = `192.0.2.${++clientId}`;
  const post = (
    path: string,
    body: object,
    token?: string,
    headers?: Record<string, string>,
  ) =>
    auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          "cf-connecting-ip": ip,
          "x-forwarded-for": ip,
          ...(token === undefined ? {} : { "x-captcha-response": token }),
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
  const seedUser = async ({ emailVerified = true } = {}) => {
    const context = await auth.$context;
    await context.internalAdapter.createUser(
      { email: "known@example.com", name: "Known user", emailVerified },
      { method: "email-otp" },
    );
  };
  return {
    auth,
    emails,
    database,
    post,
    seedUser,
    customerSearch,
    customerList,
    customerCreate,
  };
}

const freshAccount = {
  email: "new@example.com",
  name: "New user",
};

const signInCode = { type: "sign-in" as const };

// Each sender answers known and unknown addresses alike; only email reveals it.
const senders = [
  {
    path: "/email-otp/send-verification-otp",
    body: signInCode,
    sent: { known: 1, unknown: 1 },
  },
  {
    path: "/send-verification-email",
    body: {},
    sent: { known: 1, unknown: 0 },
  },
];

function codeFrom(message: EmailMessage | undefined) {
  const code = /sign-in code is ([^.]+)\./.exec(message?.text ?? "")?.[1];
  assert(code);
  return code;
}

afterEach(() => {
  mock.restore();
});

function mockSiteverify(
  result: object = {
    success: true,
    hostname: "localhost",
    action: "auth-email",
  },
) {
  return spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0]) => {
        expect(String(input)).toBe(
          "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        );

        return Response.json(result);
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
}

// The memory adapter omits null columns that Postgres returns.
function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== null)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, shape(item)]),
    );
  return typeof value;
}

for (const { path, body } of senders) {
  test(`${path} requires CAPTCHA before sending`, async () => {
    const { post, emails, seedUser } = createTestAuth();
    await seedUser({ emailVerified: false });
    const response = await post(path, { email: "known@example.com", ...body });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "MISSING_RESPONSE" });
    expect(emails).toHaveLength(0);
  });

  test(`${path} accepts valid tokens and keeps account responses generic`, async () => {
    const { post, emails, seedUser } = createTestAuth();
    await seedUser({ emailVerified: false });
    const verify = mockSiteverify();
    const sent = { known: 0, unknown: 0 };
    const bodies: unknown[] = [];
    for (const [kind, email] of [
      ["known", "known@example.com"],
      ["unknown", "unknown@example.com"],
    ] as const) {
      const before = emails.length;
      const response = await post(path, { email, ...body }, "valid-token");

      expect(response.status).toBe(200);

      bodies.push(shape(await response.json()));
      sent[kind] = emails.length - before;
    }

    expect(bodies[0]).toEqual(bodies[1]);
    expect(verify).toHaveBeenCalledTimes(2);
    expect(sent).toEqual(senders.find((s) => s.path === path)!.sent);
  });

  test(`${path} rejects invalid tokens for known and unknown accounts`, async () => {
    const { post, emails, seedUser } = createTestAuth();
    await seedUser({ emailVerified: false });
    const verify = mockSiteverify({
      success: false,
      "error-codes": ["invalid-input-response"],
    });
    for (const email of ["known@example.com", "unknown@example.com"]) {
      const response = await post(path, { email, ...body }, "invalid-token");

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        message: "Captcha verification failed",
        code: "VERIFICATION_FAILED",
      });
    }

    expect(verify).toHaveBeenCalledTimes(2);
    expect(emails).toHaveLength(0);
  });

  test(`${path} missing CAPTCHA attempts consume the rate limit`, async () => {
    const { post, emails } = createTestAuth();
    const verify = mockSiteverify();
    for (let attempt = 0; attempt < 3; attempt++) {
      expect(
        (await post(path, { email: "unknown@example.com", ...body })).status,
      ).toBe(400);
    }

    expect(
      (await post(path, { email: "unknown@example.com", ...body })).status,
    ).toBe(429);
    expect(verify).not.toHaveBeenCalled();
    expect(emails).toHaveLength(0);
  });
}

for (const result of [
  { success: true, hostname: "attacker.example", action: "auth-email" },
  { success: true, action: "auth-email" },
  { success: true, hostname: "localhost", action: "other-action" },
  { success: true, hostname: "localhost" },
  { success: false, "error-codes": ["timeout-or-duplicate"] },
]) {
  test(`Turnstile fails closed for ${JSON.stringify(result)}`, async () => {
    const { post, emails, seedUser } = createTestAuth();
    await seedUser({ emailVerified: false });
    mockSiteverify(result);
    for (const { path, body } of senders) {
      const response = await post(
        path,
        { email: "known@example.com", ...body },
        "wrong-context",
      );

      expect(response.status).toBe(403);
    }

    expect(emails).toHaveLength(0);
  });
}

const signInCodeRequest = {
  email: freshAccount.email,
  ...signInCode,
};

test("a second configured hostname is accepted", async () => {
  const { post, emails } = createTestAuth();
  mockSiteverify({
    success: true,
    hostname: "www.texfolia.com",
    action: "auth-email",
  });

  expect(
    (
      await post(
        "/email-otp/send-verification-otp",
        signInCodeRequest,
        "valid-token",
      )
    ).status,
  ).toBe(200);
  expect(emails).toHaveLength(1);
});

test("Siteverify outages fail closed", async () => {
  const { post, emails, database } = createTestAuth();
  spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(async () => new Response("Unavailable", { status: 503 }), {
      preconnect: globalThis.fetch.preconnect,
    }),
  );

  expect(
    (await post("/email-otp/send-verification-otp", signInCodeRequest, "token"))
      .status,
  ).toBe(500);
  expect(database.user).toHaveLength(0);
  expect(emails).toHaveLength(0);
});

test("an email code signs in once and creates a verified user", async () => {
  const { post, database, emails, customerSearch, customerCreate } =
    createTestAuth();
  mockSiteverify();
  const sent = await post(
    "/email-otp/send-verification-otp",
    { ...signInCodeRequest, name: freshAccount.name },
    "valid-token",
  );

  expect(sent.status).toBe(200);
  expect(database.user).toHaveLength(0);
  expect(database.session).toHaveLength(0);
  expect(emails).toHaveLength(1);

  const code = codeFrom(emails[0]);

  const signIn = await post("/sign-in/email-otp", {
    email: freshAccount.email,
    otp: code,
    name: freshAccount.name,
  });

  expect(signIn.status).toBe(200);
  expect(database.user).toMatchObject([
    {
      email: freshAccount.email,
      name: freshAccount.name,
      emailVerified: true,
    },
  ]);
  expect(database.session).toHaveLength(1);
  expect(signIn.headers.getSetCookie().join("\n")).toContain(
    "better-auth.last_used_login_method=email-otp",
  );
  expect(customerSearch).not.toHaveBeenCalled();
  expect(customerCreate).not.toHaveBeenCalled();

  const again = await post("/sign-in/email-otp", {
    email: freshAccount.email,
    otp: code,
  });

  expect(again.status).toBe(400);
  expect(await again.json()).toMatchObject({ code: "INVALID_OTP" });
  expect(database.session).toHaveLength(1);
});

test("a wrong email code is rejected and attempts are limited", async () => {
  const { post, emails } = createTestAuth();
  mockSiteverify();

  expect(
    (
      await post(
        "/email-otp/send-verification-otp",
        signInCodeRequest,
        "valid-token",
      )
    ).status,
  ).toBe(200);

  const code = codeFrom(emails[0]);
  const wrong = {
    email: freshAccount.email,
    otp: code === "000000" ? "000001" : "000000",
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await post("/sign-in/email-otp", wrong);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_OTP" });
  }
  const locked = await post("/sign-in/email-otp", wrong, undefined, {
    "cf-connecting-ip": "192.0.2.40",
    "x-forwarded-for": "192.0.2.40",
  });

  expect(locked.status).toBe(403);
  expect(await locked.json()).toMatchObject({ code: "TOO_MANY_ATTEMPTS" });

  const afterLock = await post(
    "/sign-in/email-otp",
    { email: freshAccount.email, otp: code },
    undefined,
    { "cf-connecting-ip": "192.0.2.41", "x-forwarded-for": "192.0.2.41" },
  );

  expect(afterLock.status).toBe(400);
  expect(await afterLock.json()).toMatchObject({ code: "INVALID_OTP" });
});

test("email code sends are rate limited", async () => {
  const { post, emails } = createTestAuth();
  mockSiteverify();
  for (let attempt = 0; attempt < 3; attempt++) {
    expect(
      (
        await post(
          "/email-otp/send-verification-otp",
          signInCodeRequest,
          "valid-token",
        )
      ).status,
    ).toBe(200);
  }

  expect(
    (
      await post(
        "/email-otp/send-verification-otp",
        signInCodeRequest,
        "valid-token",
      )
    ).status,
  ).toBe(429);
  expect(emails).toHaveLength(3);
});

test.each(["email-verification", "forget-password"])(
  "a %s code request answers known and unknown addresses alike and sends nothing",
  async (type) => {
    const { post, emails, seedUser } = createTestAuth();
    await seedUser();
    mockSiteverify();
    for (const email of ["known@example.com", "unknown@example.com"]) {
      const response = await post(
        "/email-otp/send-verification-otp",
        { email, type },
        "valid-token",
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true });
    }

    expect(emails).toHaveLength(0);
  },
);

test.each([
  "/email-otp/request-password-reset",
  "/forget-password/email-otp",
  "/email-otp/reset-password",
])("%s is disabled", async (path) => {
  const { post, emails, seedUser } = createTestAuth();
  await seedUser();
  const response = await post(path, {
    email: "known@example.com",
    otp: "000000",
    password: "a-long-password-123",
  });

  expect(response.status).toBe(404);
  expect(emails).toHaveLength(0);
});

test("email change requires CAPTCHA before its session check", async () => {
  const { post, emails } = createTestAuth();
  const response = await post("/change-email", {
    newEmail: "new@example.com",
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: "MISSING_RESPONSE" });
  expect(emails).toHaveLength(0);
});

test("rate limits are counted in the database, except for session reads and Stripe webhooks", async () => {
  const { auth, post, database } = createTestAuth();
  await post("/sign-in/email-otp", {
    email: "unknown@example.com",
    otp: "000000",
  });

  expect(database.rateLimit).toMatchObject([{ count: 1 }]);

  await auth.handler(
    new Request("http://localhost:3000/api/auth/get-session", {
      headers: { "cf-connecting-ip": "192.0.2.250" },
    }),
  );
  await post("/stripe/webhook", {});

  expect(database.rateLimit).toHaveLength(1);
});

test("email change and organization invitations require a session", async () => {
  const { post, emails } = createTestAuth();
  mockSiteverify();
  for (const path of ["/change-email", "/organization/invite-member"]) {
    const response = await post(
      path,
      { newEmail: "new@example.com", email: "new@example.com", role: "member" },
      "valid-token",
    );

    expect(response.status).toBe(401);
  }

  expect(emails).toHaveLength(0);
});

for (const path of [
  "/email-otp/send-verification-otp/",
  "//email-otp/send-verification-otp",
  "/email-otp//send-verification-otp",
  "/%65mail-otp/send-verification-otp",
]) {
  test(`path normalization cannot bypass CAPTCHA: ${path}`, async () => {
    const { post, emails, database, seedUser } = createTestAuth();
    await seedUser();

    expect(
      (await post(path, { email: "known@example.com", ...signInCode })).ok,
    ).toBe(false);
    expect(database.user).toHaveLength(1);
    expect(emails).toHaveLength(0);
  });
}

test("empty or malformed hostname policy is rejected", () => {
  for (const hostnames of [
    "",
    " , ",
    "https://www.texfolia.com",
    "*.texfolia.com",
  ]) {
    expect(() => productionOptions(hostnames)).toThrow();
  }
});

test("an absent hostname list allows only the configured auth hostname", async () => {
  const { post, emails } = createTestAuth(null);
  const verify = mockSiteverify();

  expect(
    (
      await post(
        "/email-otp/send-verification-otp",
        signInCodeRequest,
        "valid-token",
      )
    ).status,
  ).toBe(200);

  verify.mockRestore();
  mockSiteverify({
    success: true,
    hostname: "www.texfolia.com",
    action: "auth-email",
  });

  expect(
    (
      await post(
        "/email-otp/send-verification-otp",
        { email: "other@example.com", ...signInCode },
        "other-host-token",
      )
    ).status,
  ).toBe(403);
  expect(emails).toHaveLength(1);
});

test("signing out clears the build files the browser kept", async () => {
  const { post } = createTestAuth();
  const response = await post("/sign-out", {});

  expect(response.headers.get("Clear-Site-Data")).toBe('"cache"');

  const other = await post("/sign-in/email-otp", {});

  expect(other.headers.has("Clear-Site-Data")).toBe(false);
});

test("hostname configuration accepts whitespace and normalizes case", async () => {
  const { post, emails } = createTestAuth(" LOCALHOST, WWW.TEXFOLIA.COM ");
  mockSiteverify();

  expect(
    (
      await post(
        "/email-otp/send-verification-otp",
        signInCodeRequest,
        "valid-token",
      )
    ).status,
  ).toBe(200);
  expect(emails).toHaveLength(1);
});

const turnstileTestSecret = "1x0000000000000000000000000000000AA";

test("Turnstile test keys pass on localhost without hostname or action", async () => {
  const { post, emails } = createTestAuth(undefined, {
    TURNSTILE_SECRET: turnstileTestSecret,
  });
  // What Cloudflare's siteverify answers for a test secret.
  mockSiteverify({ success: true, hostname: "example.com" });

  expect(
    (
      await post(
        "/email-otp/send-verification-otp",
        signInCodeRequest,
        "XXXX.DUMMY.TOKEN.XXXX",
      )
    ).status,
  ).toBe(200);
  expect(emails).toHaveLength(1);
});

test("Turnstile test keys are rejected off localhost", () => {
  expect(() =>
    productionOptions("app.texfolia.com", {
      BETTER_AUTH_URL: "https://app.texfolia.com",
      TURNSTILE_SECRET: turnstileTestSecret,
    }),
  ).toThrow("Turnstile test keys only work on localhost.");
});
