import {
  BETTER_AUTH_SECRET,
  GITHUB_CLIENT_ID,
  GITHUB_CLIENT_SECRET,
  GITLAB_CLIENT_ID,
  GITLAB_CLIENT_SECRET,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  MICROSOFT_CLIENT_ID,
  MICROSOFT_CLIENT_SECRET,
  ORIGIN,
  STRIPE_PRO_PRICE_ID,
  STRIPE_SECRET_KEY,
  STRIPE_TEAM_PRICE_ID,
  STRIPE_WEBHOOK_SECRET,
} from "$app/env/private";
import { getRequestEvent } from "$app/server";
import { apiKey } from "@better-auth/api-key";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { mcp } from "@better-auth/mcp";
import { stripe as betterAuthStripe } from "@better-auth/stripe";
import {
  betterAuth,
  type BetterAuthOptions,
  type BetterAuthPlugin,
} from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";
import { organization } from "better-auth/plugins/organization";
import { sveltekitCookies } from "better-auth/svelte-kit";
import Stripe from "stripe";

import {
  assertBillingScope,
  handleStripeCreditEvent,
} from "#lib/server/billing.ts";
import type { Db } from "#lib/server/db/index.ts";
import * as schema from "#lib/server/db/schema.ts";
import {
  ensurePersonalOrganization,
  isOrganizationAdmin,
  resolveUserOrganization,
} from "#lib/server/organizations.ts";

async function sendEmailFallback(
  platformEnv: App.Platform["env"] | undefined,
  to: string,
  subject: string,
  text: string,
) {
  if (platformEnv?.EMAIL) {
    await platformEnv.EMAIL.send({
      from: "Texfolia <noreply@texfolia.com>",
      to,
      subject,
      text,
    });
    return;
  }
  console.info(
    `[texfolia-mail] to=${to} subject=${JSON.stringify(subject)}\n${text}`,
  );
}

export function createAuth(db: Db, platformEnv?: App.Platform["env"]) {
  const baseURL = ORIGIN;
  const parsed = new URL(baseURL);
  const alternate = new URL(baseURL);
  if (parsed.hostname === "localhost") alternate.hostname = "127.0.0.1";
  else if (parsed.hostname === "127.0.0.1") alternate.hostname = "localhost";

  const socialProviders: NonNullable<BetterAuthOptions["socialProviders"]> = {};
  for (const [name, clientId, clientSecret] of [
    ["github", GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET],
    ["google", GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET],
    ["gitlab", GITLAB_CLIENT_ID, GITLAB_CLIENT_SECRET],
    ["microsoft", MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET],
  ] as const) {
    if (clientId && clientSecret)
      socialProviders[name] = { clientId, clientSecret };
  }

  const stripeClient = new Stripe(STRIPE_SECRET_KEY || "sk_test_placeholder");

  return betterAuth({
    appName: "Texfolia",
    baseURL,
    secret: BETTER_AUTH_SECRET,
    trustedOrigins:
      alternate.origin !== parsed.origin ? [alternate.origin] : undefined,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }) as BetterAuthOptions["database"],
    databaseHooks: {
      user: {
        create: {
          after: async (createdUser) => {
            await ensurePersonalOrganization(db, {
              id: createdUser.id,
              name: createdUser.name,
              email: createdUser.email,
            });
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const activeOrgId = (
              session as { activeOrganizationId?: string | null }
            ).activeOrganizationId;
            if (activeOrgId) return { data: session };
            const org = await resolveUserOrganization(db, session.userId);
            if (!org) return { data: session };
            return {
              data: {
                ...session,
                activeOrganizationId: org.id,
              },
            };
          },
        },
      },
    },
    session: {
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        assertBillingScope(ctx);
      }),
    },
    emailAndPassword: { enabled: false },
    user: {
      additionalFields: {
        settings: {
          type: "string",
          required: false,
          input: false,
        },
      },
      changeEmail: {
        enabled: true,
        async sendChangeEmailConfirmation({ user, newEmail, url }) {
          await sendEmailFallback(
            platformEnv,
            user.email,
            "Confirm your new Texfolia email",
            `Confirm changing your email to ${newEmail}: ${url}`,
          );
        },
      },
      deleteUser: {
        enabled: true,
        async sendDeleteAccountVerification({ user, url }) {
          await sendEmailFallback(
            platformEnv,
            user.email,
            "Confirm deleting your Texfolia account",
            `Confirm account deletion: ${url}`,
          );
        },
      },
    },
    socialProviders,
    plugins: [
      apiKey({
        defaultPrefix: "tf_",
        requireName: true,
        rateLimit: { enabled: false },
        enableSessionForAPIKeys: false,
      }) as unknown as BetterAuthPlugin,
      organization({
        teams: { enabled: true },
        async sendInvitationEmail(data) {
          const inviteUrl = `${baseURL}/accept-invitation/${data.id}`;
          await sendEmailFallback(
            platformEnv,
            data.email,
            `You've been invited to ${data.organization.name} on Texfolia`,
            `Accept your invitation: ${inviteUrl}`,
          );
        },
      }),
      emailOTP({
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== "sign-in") return;
          await sendEmailFallback(
            platformEnv,
            email,
            `Your Texfolia sign-in code: ${otp}`,
            `Enter this 6-digit code to sign in to Texfolia: ${otp}`,
          );
        },
      }),
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: `${baseURL}/mcp`,
        scopes: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "mcp:read",
          "mcp:write",
        ],
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
      }) as unknown as BetterAuthPlugin,
      betterAuthStripe({
        stripeClient,
        stripeWebhookSecret: STRIPE_WEBHOOK_SECRET || "whsec_placeholder",
        createCustomerOnSignUp: false,
        organization: { enabled: true },
        onEvent: (event) => handleStripeCreditEvent(db, event),
        subscription: {
          enabled: true,
          authorizeReference: async ({ user: u, referenceId }) => {
            return isOrganizationAdmin(db, referenceId, u.id);
          },
          plans: [
            { name: "pro", priceId: STRIPE_PRO_PRICE_ID },
            {
              name: "team",
              priceId: STRIPE_TEAM_PRICE_ID,
              seatPriceId: STRIPE_TEAM_PRICE_ID,
            },
          ],
          getCheckoutSessionParams: ({ subscription: sub }) => ({
            params: {
              automatic_tax: { enabled: true },
              billing_address_collection: "required",
              tax_id_collection: { enabled: true },
              ...(sub.stripeCustomerId
                ? { customer_update: { name: "auto", address: "auto" } }
                : {}),
            },
          }),
        },
      }) as unknown as BetterAuthPlugin,
      sveltekitCookies(getRequestEvent),
    ],
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { joins: true },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
