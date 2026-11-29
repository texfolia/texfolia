import { afterEach, expect, mock, spyOn, test } from "bun:test";
import assert from "node:assert/strict";

import { createDb } from "@texfolia/db";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

import {
  resetPasswordEmail,
  verifyEmailEmail,
  type EmailMessage,
} from "#/lib/email";

import { createAuth } from "./auth";

let clientId = 0;
const knownPassword = "a-long-password-123";

function productionOptions(
  hostnames: string | null = "localhost, www.texfolia.com",
) {
  const env = {
    BETTER_AUTH_URL: "http://localhost:3000",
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

function createTestAuth(hostnames?: string | null) {
  const options = productionOptions(hostnames);
  const emails: EmailMessage[] = [];
  const database = {
    user: [],
    session: [],
    account: [],
    verification: [],
    rateLimit: [],
    twoFactor: [],
    passkey: [],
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
    secret: "auth-abuse-integration-test-secret-at-least-32-characters",
    database: memoryAdapter(database),
    logger: { disabled: true },
    emailAndPassword: {
      ...options.emailAndPassword,
      async sendResetPassword({ user, url }) {
        emails.push(resetPasswordEmail({ to: user.email, url }));
      },
    },
    emailVerification: {
      ...options.emailVerification,
      async sendVerificationEmail({ user, url }) {
        emails.push(verifyEmailEmail({ to: user.email, url }));
      },
    },
  });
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
    const user = await context.internalAdapter.createUser(
      { email: "known@example.com", name: "Known user", emailVerified },
      { method: "email" },
    );
    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await context.password.hash(knownPassword),
    });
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

const newAccount = {
  email: "new@example.com",
  name: "New user",
  password: knownPassword,
};

// Each sender answers known and unknown addresses alike; only email reveals it.
const senders = [
  {
    path: "/sign-up/email",
    body: { name: "New user", password: knownPassword },
    sent: { known: 0, unknown: 1 },
  },
  {
    path: "/request-password-reset",
    body: { redirectTo: "/reset-password" },
    sent: { known: 1, unknown: 0 },
  },
  {
    path: "/send-verification-email",
    body: {},
    sent: { known: 1, unknown: 0 },
  },
];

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

test("a second configured hostname is accepted", async () => {
  const { post, emails } = createTestAuth();
  mockSiteverify({
    success: true,
    hostname: "www.texfolia.com",
    action: "auth-email",
  });
  expect((await post("/sign-up/email", newAccount, "valid-token")).status).toBe(
    200,
  );
  expect(emails).toHaveLength(1);
});

test("Siteverify outages fail closed", async () => {
  const { post, emails, database } = createTestAuth();
  spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(async () => new Response("Unavailable", { status: 503 }), {
      preconnect: globalThis.fetch.preconnect,
    }),
  );
  expect((await post("/sign-up/email", newAccount, "token")).status).toBe(500);
  expect(database.user).toHaveLength(0);
  expect(emails).toHaveLength(0);
});

test("sign-up sends a verification link, and the account cannot sign in until it is opened", async () => {
  const { auth, post, database, emails, customerSearch, customerCreate } =
    createTestAuth();
  mockSiteverify();
  const signUp = await post("/sign-up/email", newAccount, "valid-token");
  expect(signUp.status).toBe(200);
  expect(await signUp.json()).toMatchObject({
    token: null,
    user: { emailVerified: false },
  });
  expect(signUp.headers.getSetCookie()).toEqual([]);
  expect(database.session).toHaveLength(0);
  expect(emails).toHaveLength(1);

  const signIn = await post(
    "/sign-in/email",
    { email: newAccount.email, password: newAccount.password },
    "valid-token",
  );
  expect(signIn.status).toBe(403);
  expect(await signIn.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
  expect(database.session).toHaveLength(0);
  // Signing in again resends the link.
  expect(emails).toHaveLength(2);

  const link = /(http\S+?)\.? The link/.exec(emails[1]?.text ?? "")?.[1];
  assert(link);
  const verified = await auth.handler(new Request(link));
  expect(verified.status).toBe(302);
  expect(database.user).toMatchObject([{ emailVerified: true }]);
  expect(database.session).toHaveLength(1);
  expect(customerSearch).not.toHaveBeenCalled();
  expect(customerCreate).not.toHaveBeenCalled();
});

test("a password reset link works once and signs out every session", async () => {
  const { auth, post, database, emails, seedUser } = createTestAuth();
  await seedUser();
  mockSiteverify();
  expect(
    (
      await post(
        "/sign-in/email",
        { email: "known@example.com", password: knownPassword },
        "valid-token",
      )
    ).status,
  ).toBe(200);
  expect(database.session).toHaveLength(1);

  expect(
    (
      await post(
        "/request-password-reset",
        { email: "known@example.com", redirectTo: "/reset-password" },
        "valid-token",
      )
    ).status,
  ).toBe(200);
  const link = /(http\S+?)\.? The link/.exec(emails[0]?.text ?? "")?.[1];
  assert(link);
  const opened = await auth.handler(new Request(link));
  expect(opened.status).toBe(302);
  const token = new URL(
    opened.headers.get("location") ?? "",
    "http://localhost:3000",
  ).searchParams.get("token");
  assert(token);

  const newPassword = "a-new-long-password-456";
  expect((await post("/reset-password", { token, newPassword })).status).toBe(
    200,
  );
  expect(database.session).toHaveLength(0);
  expect(
    (await post("/reset-password", { token, newPassword: "x".repeat(12) }))
      .status,
  ).toBe(400);
  expect(
    (
      await post(
        "/sign-in/email",
        { email: "known@example.com", password: newPassword },
        "valid-token",
      )
    ).status,
  ).toBe(200);
});

test("OTP sign-in endpoints no longer exist", async () => {
  const { post, emails } = createTestAuth();
  for (const path of [
    "/email-otp/send-verification-otp",
    "/sign-in/email-otp",
    "/email-otp/request-email-change",
  ]) {
    expect(
      (await post(path, { email: "known@example.com", type: "sign-in" }))
        .status,
    ).toBe(404);
  }
  expect(emails).toHaveLength(0);
});

test("password sign-in requires CAPTCHA", async () => {
  const { post, seedUser } = createTestAuth();
  await seedUser();
  const verify = mockSiteverify();
  const body = { email: "known@example.com", password: "wrong-password-123" };
  const missing = await post("/sign-in/email", body);
  expect(missing.status).toBe(400);
  expect(await missing.json()).toMatchObject({ code: "MISSING_RESPONSE" });
  expect(verify).not.toHaveBeenCalled();
  // A valid token reaches the password check.
  expect((await post("/sign-in/email", body, "valid-token")).status).toBe(401);
  expect(verify).toHaveBeenCalledTimes(1);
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
  await post("/reset-password", { token: "unknown", newPassword: "x" });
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
  "/request-password-reset/",
  "//request-password-reset",
  "/sign-up//email",
  "/%73ign-up/email",
]) {
  test(`path normalization cannot bypass CAPTCHA: ${path}`, async () => {
    const { post, emails, database, seedUser } = createTestAuth();
    await seedUser();
    expect(
      (await post(path, { ...newAccount, email: "known@example.com" })).ok,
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

test("password attempts are rate limited", async () => {
  const { post, seedUser } = createTestAuth();
  await seedUser();
  mockSiteverify();
  const attempt = () =>
    post(
      "/sign-in/email",
      { email: "known@example.com", password: "wrong-password-123" },
      "valid-token",
    );
  for (let i = 0; i < 3; i++) {
    expect((await attempt()).status).toBe(401);
  }
  expect((await attempt()).status).toBe(429);
});

test("an absent hostname list allows only the configured auth hostname", async () => {
  const { post, emails } = createTestAuth(null);
  const verify = mockSiteverify();
  expect((await post("/sign-up/email", newAccount, "valid-token")).status).toBe(
    200,
  );
  verify.mockRestore();
  mockSiteverify({
    success: true,
    hostname: "www.texfolia.com",
    action: "auth-email",
  });
  expect(
    (
      await post(
        "/sign-up/email",
        { ...newAccount, email: "other@example.com" },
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
  const other = await post("/sign-in/email", {});
  expect(other.headers.has("Clear-Site-Data")).toBe(false);
});

test("hostname configuration accepts whitespace and normalizes case", async () => {
  const { post, emails } = createTestAuth(" LOCALHOST, WWW.TEXFOLIA.COM ");
  mockSiteverify();
  expect((await post("/sign-up/email", newAccount, "valid-token")).status).toBe(
    200,
  );
  expect(emails).toHaveLength(1);
});

test("unused 2FA email OTP endpoints are disabled", async () => {
  const { post } = createTestAuth();
  for (const path of ["/two-factor/send-otp", "/two-factor/verify-otp"]) {
    expect((await post(path, { code: "123456" })).status).toBe(404);
  }
});

for (const path of [
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
]) {
  test(`2FA verification endpoints are rate limited: ${path}`, async () => {
    const { post } = createTestAuth();
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await post(path, { code: "000000" });
      expect(response.status).toBe(401);
    }
    const limited = await post(path, { code: "000000" });
    expect(limited.status).toBe(429);
  });
}

test("public passkey authentication routes are rate limited", async () => {
  const { auth, post } = createTestAuth();
  const ip = `192.0.2.${++clientId}`;
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await auth.handler(
      new Request(
        "http://localhost:3000/api/auth/passkey/generate-authenticate-options",
        {
          method: "GET",
          headers: {
            origin: "http://localhost:3000",
            "cf-connecting-ip": ip,
          },
        },
      ),
    );
    expect(response.status).toBe(200);
  }
  const limitedOptions = await auth.handler(
    new Request(
      "http://localhost:3000/api/auth/passkey/generate-authenticate-options",
      {
        method: "GET",
        headers: {
          origin: "http://localhost:3000",
          "cf-connecting-ip": ip,
        },
      },
    ),
  );
  expect(limitedOptions.status).toBe(429);

  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await post("/passkey/verify-authentication", {
      response: {},
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(429);
  }
  const limitedVerify = await post("/passkey/verify-authentication", {
    response: {},
  });
  expect(limitedVerify.status).toBe(429);
});

test("2FA and passkey management endpoints require an authenticated session", async () => {
  const { auth, post } = createTestAuth();
  for (const path of [
    "/two-factor/enable",
    "/two-factor/disable",
    "/two-factor/generate-backup-codes",
    "/passkey/update-passkey",
    "/passkey/delete-passkey",
  ]) {
    const response = await post(path, { id: "pk-1", name: "Key" });
    expect(response.status).toBe(401);
  }
  for (const path of [
    "/passkey/generate-register-options",
    "/passkey/list-user-passkeys",
  ]) {
    const response = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "GET",
        headers: {
          origin: "http://localhost:3000",
          "cf-connecting-ip": `192.0.2.${++clientId}`,
        },
      }),
    );
    expect(response.status).toBe(401);
  }
});
