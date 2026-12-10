import { AsyncLocalStorage } from "node:async_hooks";

import { cimd } from "@better-auth/cimd";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { mcp } from "@better-auth/mcp";
import type { Db } from "@texfolia/db";
import * as schema from "@texfolia/db/schema";
import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { lastLoginMethod } from "better-auth/plugins";
import { captcha } from "better-auth/plugins/captcha";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import * as v from "valibot";

import { createDbAuditWriter } from "#/lib/audit/audit.server";
import { forgetAiSubscription } from "#/lib/billing/metering";
import {
  assertBillingScope,
  createBillingPlugin,
  getLazyStripeClient,
  isStripeAutomaticTaxEnabled,
} from "#/lib/billing/stripe";
import { forgetCompilePlans } from "#/lib/builds/plans.server";
import { type EmailMessage, sendEmail } from "#/lib/email/delivery";
import {
  changeEmailConfirmationEmail,
  deleteAccountEmail,
  signInCodeEmail,
  verifyEmailEmail,
} from "#/lib/email/messages";
import {
  createClientMetadataFetch,
  mcpResource,
  mcpScopes,
} from "#/lib/mcp/oauth";
import {
  afterOrganizationAuth,
  beforeOrganizationAuth,
  createOrganizationPlugin,
} from "#/lib/organizations/organization-auth";
import {
  memberOrganizations,
  syncSeats,
} from "#/lib/organizations/organization-policy";
import {
  deletionNotice,
  type LiveProjects,
  teamAccessNotice,
} from "#/lib/projects/live";

import { readAuthEnv } from "./auth-env";
import { AUTH_EMAIL_CAPTCHA_ACTION } from "./captcha-action";

// The Better Auth setup for TanStack Start and Drizzle, as in its docs:
// https://better-auth.com/docs/integrations/tanstack. Each departure from the
// defaults is commented where it is made; apps/web/ARCHITECTURE.md#authentication
// lists them all.

// Loaded on first use because only Workers provide the binding module.
async function deliver(message: EmailMessage) {
  const { env } = await import("cloudflare:workers");
  await sendEmail(env, message);
}

/**
 * Sessions are cached in a signed cookie, so most requests do not read them from
 * the database. A session that was revoked, or whose user was deleted, keeps
 * working for up to this long where only the cookie is checked. Project access
 * is still read from the database every time, and so is the session for changes
 * to an account, organization or subscription and for live connections.
 */
export const sessionOptions = {
  cookieCache: { enabled: true, maxAge: 5 * 60 },
};

// Better Auth reads the database itself before changing an account.
const authoritativePaths = [
  "/organization/",
  "/subscription/",
  "/revoke-session",
  "/revoke-other-sessions",
  "/revoke-sessions",
];

export const beforeAuth = createAuthMiddleware(async (ctx) => {
  assertBillingScope(ctx);
  await beforeOrganizationAuth(ctx);
  const cookie = ctx.headers?.get("cookie");
  if (
    !cookie ||
    !authoritativePaths.some((prefix) => ctx.path.startsWith(prefix))
  )
    return;
  // Without the cached session, the endpoint reads it from the database. A cached
  // user can also lack the Stripe customer that another request just created.
  const cached = ctx.context.authCookies.sessionData.name;
  return {
    context: {
      headers: new Headers({
        cookie: cookie
          .split(";")
          .map((pair) => pair.trim())
          .filter(
            (pair) =>
              // Large sessions are split into `name.0`, `name.1` and so on.
              !pair.startsWith(`${cached}=`) && !pair.startsWith(`${cached}.`),
          )
          .join("; "),
      }),
    },
  };
});

export function createAfterAuth(
  options: Parameters<typeof afterOrganizationAuth>[1],
) {
  return createAuthMiddleware(async (ctx) => {
    // Browsers keep build files, which the next user must not find.
    if (ctx.path === "/sign-out" || ctx.path === "/delete-user")
      ctx.setHeader("Clear-Site-Data", '"cache"');
    await afterOrganizationAuth(ctx, options);
  });
}

// https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const turnstileTestSecret = /^[123]x0{31}AA$/;
const localHostnames = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The database, live projects, and background scheduler one request's auth calls use. */
export type AuthRequest = {
  db: Db;
  live?: LiveProjects;
  waitUntil?: (promise: Promise<unknown>) => void;
};

// Hooks that run before and after one change keep what they found here, so
// concurrent requests on a shared instance don't see each other's.
type AuthRequestState = AuthRequest & {
  deleting: ReturnType<typeof deletionNotice>;
  teams: ReturnType<typeof teamAccessNotice>;
  // The organizations of an account being deleted.
  leaving: string[];
};

function requestState(request: AuthRequest): AuthRequestState {
  return {
    ...request,
    deleting: deletionNotice({ db: request.db, live: request.live }),
    teams: teamAccessNotice({ db: request.db, live: request.live }),
    leaving: [],
  };
}

// Forwards every property read to the object `current` returns at that moment.
function forward<T extends object>(current: () => T): T {
  return new Proxy({} as T, {
    get(_, key) {
      const target = current();
      const property: unknown = Reflect.get(target, key);
      return typeof property === "function" ? property.bind(target) : property;
    },
    has: (_, key) => Reflect.has(current(), key),
  });
}

const requests = new AsyncLocalStorage<AuthRequestState>();

/**
 * Runs `run` with `request` as the database and live projects of the shared
 * instance from `sharedAuth`. Work that `run` starts, including a streamed
 * response body, keeps them.
 */
export function withAuthRequest<T>(request: AuthRequest, run: () => T) {
  return requests.run(requestState(request), run);
}

let shared: Auth | undefined;

/**
 * One instance per isolate, as in the Better Auth docs: building one per
 * request costs a few milliseconds of CPU for its plugins and endpoints. A
 * Worker can't share a database connection between requests, so the instance
 * uses the one `withAuthRequest` sets (src/start.ts) and throws outside it.
 */
export function sharedAuth(): Auth {
  return (shared ??= configureAuth(() => {
    const state = requests.getStore();
    if (!state) throw new Error("Auth used outside withAuthRequest");
    return state;
  }));
}

/** An instance bound to one database, for work outside a request's scope. */
export function createAuth(db: Db, live?: LiveProjects) {
  const state = requestState({ db, live });
  return configureAuth(() => state);
}

// Reads its secrets from process.env and throws if sign-in can't work.
// BETTER_AUTH_URL is the app origin (https://app.texfolia.com in production),
// where OAuth callbacks land.
function configureAuth(current: () => AuthRequestState) {
  const db = forward(() => current().db);
  const env = readAuthEnv(process.env);
  const baseURL = env.BETTER_AUTH_URL;
  const parsedBaseURL = new URL(baseURL);
  const localTrustedOrigins =
    parsedBaseURL.hostname === "localhost"
      ? [
          `${parsedBaseURL.protocol}//127.0.0.1${parsedBaseURL.port ? `:${parsedBaseURL.port}` : ""}`,
        ]
      : parsedBaseURL.hostname === "127.0.0.1"
        ? [
            `${parsedBaseURL.protocol}//localhost${parsedBaseURL.port ? `:${parsedBaseURL.port}` : ""}`,
          ]
        : undefined;
  const allowedHostnames = v.parse(
    v.pipe(
      v.array(
        v.pipe(
          v.string(),
          v.regex(
            /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(?:\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i,
          ),
        ),
      ),
      v.nonEmpty(),
    ),
    (process.env.TURNSTILE_HOSTNAMES ?? new URL(baseURL).hostname)
      .split(",")
      .map((hostname) => hostname.trim().toLowerCase())
      .filter(Boolean),
  );
  // Cloudflare's test secrets answer with hostname example.com and no action,
  // so local development skips both checks. Real hosts must use real keys.
  const turnstileSecret = env.TURNSTILE_SECRET;
  const turnstileTestKeys = turnstileTestSecret.test(turnstileSecret);
  if (turnstileTestKeys && !localHostnames.has(new URL(baseURL).hostname))
    throw new Error("Turnstile test keys only work on localhost.");
  // Most requests never reach Stripe.
  const stripeKey = process.env.STRIPE_SECRET_KEY!;
  const stripeClient = getLazyStripeClient(stripeKey);

  const deleting = forward(() => current().deleting);
  const teams = forward(() => current().teams);
  const audit = createDbAuditWriter(db);

  return betterAuth({
    appName: "Texfolia",
    baseURL,
    ...(localTrustedOrigins && { trustedOrigins: localTrustedOrigins }),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),
    session: sessionOptions,
    emailVerification: {
      async sendVerificationEmail({ user, url }) {
        await deliver(verifyEmailEmail({ to: user.email, url }));
      },
    },
    disabledPaths: [
      // A session JWT is signed with the MCP access tokens' key, so none is
      // handed out.
      "/token",
      "/get-access-token",
      "/refresh-token",
      "/email-otp/request-password-reset",
      "/forget-password/email-otp",
      "/email-otp/reset-password",
    ],
    // Counters live in Postgres: each Worker isolate has its own memory, so
    // in-memory limits would reset per isolate.
    rateLimit: {
      enabled: true,
      storage: "database",
      customRules: {
        // Session reads are frequent and neither send email nor check secrets.
        "/get-session": false,
        // Verified by signature, and all Stripe deliveries share a few IPs.
        "/stripe/webhook": false,
      },
    },
    hooks: {
      before: beforeAuth,
      after: createAfterAuth({
        db,
        audit,
        get live() {
          return current().live;
        },
      }),
    },
    account: {
      // Git integrations keep provider access tokens; store them encrypted.
      encryptOAuthTokens: true,
    },
    databaseHooks: {
      user: {
        delete: {
          async before(user, ctx) {
            if (ctx)
              current().leaving = await memberOrganizations(ctx, user.id);
          },
          async after(user, ctx) {
            if (ctx) await syncSeats(ctx, user, current().leaving);
          },
        },
      },
    },
    user: {
      changeEmail: {
        enabled: true,
        async sendChangeEmailConfirmation({ user, newEmail, url }) {
          await deliver(
            changeEmailConfirmationEmail({ to: user.email, newEmail, url }),
          );
        },
      },
      deleteUser: {
        enabled: true,
        async sendDeleteAccountVerification({ user, url }) {
          await deliver(deleteAccountEmail({ to: user.email, url }));
        },
        async beforeDelete(user) {
          await deleting.before({ userId: user.id });
        },
        async afterDelete() {
          await deleting.after();
        },
      },
    },
    socialProviders: env.socialProviders,
    plugins: [
      createOrganizationPlugin({
        baseURL,
        sendInvitationEmail: deliver,
        deleting,
        teams,
        audit,
        joined: (userId) => forgetCompilePlans(db, userId),
      }),
      captcha({
        provider: "cloudflare-turnstile",
        secretKey: turnstileSecret,
        ...(!turnstileTestKeys && {
          allowedHostnames,
          expectedAction: AUTH_EMAIL_CAPTCHA_ACTION,
        }),
        endpoints: [
          "/email-otp/send-verification-otp",
          "/send-verification-email",
          "/change-email",
        ],
      }),
      emailOTP({
        // A leaked database row must not sign anyone in.
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp, type }) {
          // The send endpoint accepts any OTP type, but only sign-in codes are used.
          if (type !== "sign-in") return;
          await deliver(signInCodeEmail({ to: email, code: otp }));
        },
      }),
      lastLoginMethod(),
      // Signs MCP access tokens. Sessions stay cookies: no JWT header is set.
      jwt({ disableSettingJwtHeader: true }),
      // Texfolia is the OAuth server for its own MCP endpoint (src/lib/mcp).
      mcp({
        resource: mcpResource(baseURL),
        loginPage: "/login",
        consentPage: "/oauth/consent",
        scopes: ["openid", "offline_access", ...mcpScopes],
        // Clients from before Client ID Metadata Documents still register
        // themselves. Registration is rate limited and grants nothing until
        // the user consents.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        // A replayed refresh token is treated as stolen.
        refreshTokenReuseInterval: 0,
        // Seeds the resource row once per isolate, even for the instances
        // createAuth builds, rather than reading it on every request.
        resourceSeedScope: "process",
      }),
      cimd({
        fetchClientMetadataResource: createClientMetadataFetch(baseURL),
        metadataProfile: "mcp-2026-07-28",
      }),
      createBillingPlugin({
        stripeClient,
        // Unverified sign-ups must not create Stripe customers; checkout does.
        createCustomerOnSignUp: false,
        webhookSecret: process.env.STRIPE_WEBHOOK_SECRET!,
        proPriceId: process.env.STRIPE_PRO_PRICE_ID!,
        teamPriceId: process.env.STRIPE_TEAM_PRICE_ID!,
        automaticTax: isStripeAutomaticTaxEnabled(),
        onSubscriptionChange: (id) => forgetAiSubscription(db, id),
        onStripeEvent: async (event) => {
          if (
            event.type === "payment_intent.succeeded" ||
            event.type === "payment_intent.payment_failed" ||
            event.type === "charge.refunded"
          ) {
            const { prepaidStripeEvent } =
              await import("#/lib/billing/prepaid-payments.server");
            await prepaidStripeEvent(db, event);
          }
        },
        onPlanChange: (referenceId) => forgetCompilePlans(db, referenceId),
        onAuditEvent: audit,
        resolveOrganizationByCustomerId: async (stripeCustomerId) => {
          const found = await db.query.organization.findFirst({
            where: { stripeCustomerId },
            columns: { id: true },
          });
          return found?.id ?? null;
        },
      }),
      tanstackStartCookies(),
    ],
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      backgroundTasks: {
        handler: (promise) => {
          const run = requests.getStore()?.waitUntil;
          if (run) run(promise);
          else void promise;
        },
      },
      database: {
        joins: true,
      },
    },
  });
}

export type Auth = ReturnType<typeof configureAuth>;
