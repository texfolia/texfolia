import { afterEach, expect, mock, spyOn, test } from "bun:test";
import assert from "node:assert/strict";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

import { createDb } from "~/db";
import type { EmailMessage } from "~/lib/email/delivery";
import { verifyEmailEmail } from "~/lib/email/messages";

import { createAuth } from "./auth";

let clientId = 0;
let outbox: EmailMessage[] = [];

void mock.module("cloudflare:workers", () => ({
  env: {
    EMAIL: {
      async send({ from: _from, ...message }: EmailMessage & { from: string }) {
        outbox.push(message);
      },
    },
  },
}));

function productionOptions(overrides: Record<string, string> = {}) {
  const env = {
    BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "auth-abuse-test-secret-at-least-32-characters",
    STRIPE_SECRET_KEY: "sk_test_auth_abuse",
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

test("local sign-in skips omitted providers but rejects incomplete credentials", () => {
  const options = productionOptions({
    GITHUB_CLIENT_ID: "",
    GITHUB_CLIENT_SECRET: "",
  });

  expect(options.socialProviders.github).toBeUndefined();
  expect(options.socialProviders.google).toBeDefined();
  expect(() => productionOptions({ GITLAB_CLIENT_SECRET: "" })).toThrow(
    "GITLAB_CLIENT_SECRET",
  );
});

test("deployed sign-in requires provider credentials and a private secret", async () => {
  const BETTER_AUTH_URL = "https://app.texfolia.com";
  const example = await Bun.file(
    new URL("../../../.env.example", import.meta.url),
  ).text();
  const BETTER_AUTH_SECRET = /^BETTER_AUTH_SECRET=(.+)$/m.exec(example)![1]!;

  expect(() =>
    productionOptions({ BETTER_AUTH_URL, MICROSOFT_CLIENT_ID: "" }),
  ).toThrow("MICROSOFT_CLIENT_ID");
  expect(() =>
    productionOptions({ BETTER_AUTH_URL, BETTER_AUTH_SECRET }),
  ).toThrow("public local default");
  expect(() => productionOptions({ BETTER_AUTH_SECRET: "" })).toThrow(
    "BETTER_AUTH_SECRET",
  );
});

function createTestAuth(overrides?: Record<string, string>) {
  const options = productionOptions(overrides);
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
  const post = (path: string, body: object, headers?: Record<string, string>) =>
    auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          "cf-connecting-ip": ip,
          "x-forwarded-for": ip,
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
  test(`${path} keeps account responses generic`, async () => {
    const { post, emails, seedUser } = createTestAuth();
    await seedUser({ emailVerified: false });
    const sent = { known: 0, unknown: 0 };
    const bodies: unknown[] = [];
    for (const [kind, email] of [
      ["known", "known@example.com"],
      ["unknown", "unknown@example.com"],
    ] as const) {
      const before = emails.length;
      const response = await post(path, { email, ...body });

      expect(response.status).toBe(200);

      bodies.push(shape(await response.json()));
      sent[kind] = emails.length - before;
    }

    expect(bodies[0]).toEqual(bodies[1]);
    expect(sent).toEqual(senders.find((s) => s.path === path)!.sent);
  });
}

const signInCodeRequest = {
  email: freshAccount.email,
  ...signInCode,
};

test("an email code signs in once and creates a verified user", async () => {
  const { post, database, emails, customerSearch, customerCreate } =
    createTestAuth();
  const sent = await post("/email-otp/send-verification-otp", {
    ...signInCodeRequest,
    name: freshAccount.name,
  });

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

  const cookies = signIn.headers.getSetCookie().join("\n");

  expect(cookies).toContain("better-auth.session_token=");
  expect(cookies).not.toContain("better-auth.last_used_login_method=");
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

  expect(
    (await post("/email-otp/send-verification-otp", signInCodeRequest)).status,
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
  const locked = await post("/sign-in/email-otp", wrong, {
    "cf-connecting-ip": "192.0.2.40",
    "x-forwarded-for": "192.0.2.40",
  });

  expect(locked.status).toBe(403);
  expect(await locked.json()).toMatchObject({ code: "TOO_MANY_ATTEMPTS" });

  const afterLock = await post(
    "/sign-in/email-otp",
    { email: freshAccount.email, otp: code },
    { "cf-connecting-ip": "192.0.2.41", "x-forwarded-for": "192.0.2.41" },
  );

  expect(afterLock.status).toBe(400);
  expect(await afterLock.json()).toMatchObject({ code: "INVALID_OTP" });
});

test("email code sends are rate limited", async () => {
  const { post, emails } = createTestAuth();
  for (let attempt = 0; attempt < 3; attempt++) {
    expect(
      (await post("/email-otp/send-verification-otp", signInCodeRequest))
        .status,
    ).toBe(200);
  }

  expect(
    (await post("/email-otp/send-verification-otp", signInCodeRequest)).status,
  ).toBe(429);
  expect(emails).toHaveLength(3);
});

test.each(["email-verification", "forget-password"])(
  "a %s code request answers known and unknown addresses alike and sends nothing",
  async (type) => {
    const { post, emails, seedUser } = createTestAuth();
    await seedUser();
    for (const email of ["known@example.com", "unknown@example.com"]) {
      const response = await post("/email-otp/send-verification-otp", {
        email,
        type,
      });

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

test("rate limits are counted in the database, except for session reads and Stripe webhooks", async () => {
  const { auth, post, database } = createTestAuth();
  await post("/sign-in/email-otp", {
    email: "unknown@example.com",
    otp: "000000",
  });

  expect(database.rateLimit).toMatchObject([{ count: 1 }]);

  const anonymous = await auth.handler(
    new Request("http://localhost:3000/api/auth/get-session", {
      headers: { "cf-connecting-ip": "192.0.2.250" },
    }),
  );

  expect(anonymous.status).toBe(200);
  expect(anonymous.headers.get("cache-control")).toContain("no-store");
  expect(await anonymous.json()).toBeNull();

  await post("/stripe/webhook", {});

  expect(database.rateLimit).toHaveLength(1);
});

test("email change and organization invitations require a session", async () => {
  const { post, emails } = createTestAuth();
  for (const path of ["/change-email", "/organization/invite-member"]) {
    const response = await post(path, {
      newEmail: "new@example.com",
      email: "new@example.com",
      role: "member",
    });

    expect(response.status).toBe(401);
  }

  expect(emails).toHaveLength(0);
});

test("signing out clears the build files the browser kept", async () => {
  const { post } = createTestAuth();
  const response = await post("/sign-out", {});

  expect(response.headers.get("Clear-Site-Data")).toBe('"cache"');

  const other = await post("/sign-in/email-otp", {});

  expect(other.headers.has("Clear-Site-Data")).toBe(false);
});
