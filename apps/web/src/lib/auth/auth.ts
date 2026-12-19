import { apiKey } from "@better-auth/api-key";
import { cimd } from "@better-auth/cimd";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { mcp } from "@better-auth/mcp";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";

import { forgetCompilePlans } from "~/data/plans.server";
import {
  deletionNotice,
  invalidateOrganizationAccess,
  type LiveProjects,
  teamAccessNotice,
} from "~/data/project-live";
import type { Db } from "~/db";
import * as schema from "~/db/schema";
import { accountSettingsField } from "~/lib/auth/account-settings";
import {
  afterOrganizationAuth,
  createOrganizationPlugin,
} from "~/lib/auth/organization-auth";
import {
  assertAccountDeletable,
  memberOrganizations,
  notifyMemberRemoval,
} from "~/lib/auth/organization-policy";
import { compileKeyPrefix } from "~/lib/compile/keys";
import { type EmailMessage, sendEmail } from "~/lib/email/delivery";
import {
  changeEmailConfirmationEmail,
  deleteAccountEmail,
  signInCodeEmail,
  verifyEmailEmail,
} from "~/lib/email/messages";
import {
  createClientMetadataFetch,
  mcpResource,
  mcpScopes,
} from "~/lib/mcp/oauth";
import { env } from "~/server-env";
import {
  assertBillingScope,
  createBillingPlugin,
  getLazyStripeClient,
} from "~/server/billing/stripe";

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

export const beforeAuth = createAuthMiddleware(async (ctx) => {
  assertBillingScope(ctx);
  await assertAccountDeletable(ctx);
  // These plugins use ordinary session middleware. Their query schemas can
  // discard disableCookieCache, so omit the cached data but keep the token.
  if (
    !ctx.path.startsWith("/organization/") &&
    !ctx.path.startsWith("/subscription/")
  )
    return;
  const cookie = ctx.headers?.get("cookie");
  if (!cookie) return;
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

export const afterAuth = createAuthMiddleware(async (ctx) => {
  // Browsers keep build files, which the next user must not find.
  if (ctx.path === "/sign-out" || ctx.path === "/delete-user")
    ctx.setHeader("Clear-Site-Data", '"cache"');
  await afterOrganizationAuth(ctx);
});

export function createAuth(
  db: Db,
  live?: LiveProjects,
  waitUntil?: (promise: Promise<unknown>) => void,
) {
  const deleting = deletionNotice({ db, live });
  const teams = teamAccessNotice({ db, live });
  let leaving: string[] = [];
  const baseURL = env.BETTER_AUTH_URL;
  const parsedBaseURL = new URL(baseURL);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(
    parsedBaseURL.hostname,
  );
  if (!env.BETTER_AUTH_SECRET?.trim())
    throw new Error("Set BETTER_AUTH_SECRET");
  if (
    !local &&
    env.BETTER_AUTH_SECRET.trim() ===
      "local-development-secret-not-for-deployment"
  )
    throw new Error(
      "BETTER_AUTH_SECRET is the public local default. Generate one with openssl rand -base64 32",
    );

  const socialProviders: NonNullable<BetterAuthOptions["socialProviders"]> = {};
  for (const [name, clientId, clientSecret] of [
    ["github", env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET],
    ["google", env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET],
    ["gitlab", env.GITLAB_CLIENT_ID, env.GITLAB_CLIENT_SECRET],
    ["microsoft", env.MICROSOFT_CLIENT_ID, env.MICROSOFT_CLIENT_SECRET],
  ] as const) {
    if (local && !clientId && !clientSecret) continue;
    if (!clientId || !clientSecret)
      throw new Error(
        `Set ${name.toUpperCase()}_CLIENT_${clientId ? "SECRET" : "ID"}`,
      );
    socialProviders[name] = { clientId, clientSecret };
  }

  const alternateOrigin = new URL(baseURL);
  if (parsedBaseURL.hostname === "localhost")
    alternateOrigin.hostname = "127.0.0.1";
  if (parsedBaseURL.hostname === "127.0.0.1")
    alternateOrigin.hostname = "localhost";
  // Most requests never reach Stripe.
  const stripeKey = env.STRIPE_SECRET_KEY ?? "";
  const stripeClient = getLazyStripeClient(stripeKey);

  return betterAuth({
    appName: "Texfolia",
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins:
      alternateOrigin.origin !== parsedBaseURL.origin
        ? [alternateOrigin.origin]
        : undefined,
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
      after: afterAuth,
    },
    account: {
      // Git integrations keep provider access tokens; store them encrypted.
      encryptOAuthTokens: true,
    },
    databaseHooks: {
      user: {
        delete: {
          async before(user, ctx) {
            if (ctx) leaving = await memberOrganizations(ctx, user.id);
          },
          async after(user, ctx) {
            if (!ctx) return;
            for (const organizationId of leaving)
              await notifyMemberRemoval(ctx, {
                organizationId,
                userId: user.id,
              });
          },
        },
      },
    },
    user: {
      additionalFields: { settings: accountSettingsField },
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
    socialProviders,
    plugins: [
      // Compile API keys. Public compiles have their own rate limiter, and a
      // key never stands in for a session.
      apiKey({
        defaultPrefix: compileKeyPrefix,
        requireName: true,
        rateLimit: { enabled: false },
        enableSessionForAPIKeys: false,
      }),
      createOrganizationPlugin({
        baseURL,
        sendInvitationEmail: deliver,
        deleting,
        teams,
        joined: (userId) => forgetCompilePlans(db, userId),
        async removed({ organizationId, userId }) {
          await invalidateOrganizationAccess({
            db,
            live,
            organizationId,
            userId,
          });
          await forgetCompilePlans(db, userId);
        },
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
      // Signs MCP access tokens. Sessions stay cookies: no JWT header is set.
      jwt({ disableSettingJwtHeader: true }),
      // Texfolia is the OAuth server for its own MCP endpoint (src/server/mcp).
      mcp({
        resource: mcpResource(baseURL),
        loginPage: "/login",
        consentPage: "/consent",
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
        webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? "",
        proPriceId: env.STRIPE_PRO_PRICE_ID ?? "",
        teamPriceId: env.STRIPE_TEAM_PRICE_ID ?? "",
        onStripeEvent: async (event) => {
          if (
            event.type === "payment_intent.succeeded" ||
            event.type === "payment_intent.payment_failed" ||
            event.type === "charge.refunded"
          ) {
            const { prepaidStripeEvent } =
              await import("~/server/billing/prepaid-payments.server");
            await prepaidStripeEvent(db, event);
          }
        },
        onPlanChange: (referenceId) => forgetCompilePlans(db, referenceId),
      }),
    ],
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      backgroundTasks: waitUntil ? { handler: waitUntil } : undefined,
      database: {
        joins: true,
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
