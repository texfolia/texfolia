import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { mcp } from "@better-auth/mcp";
import { stripe as betterAuthStripe } from "@better-auth/stripe";
import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";
import { organization } from "better-auth/plugins/organization";
import type { sveltekitCookies } from "better-auth/svelte-kit";

import { proPlan, teamPlan } from "#lib/server/billing/pricing.ts";
import {
  assertBillingScope,
  createStripeClient,
  handleStripeCreditEvent,
} from "#lib/server/billing/stripe.ts";
import type { DbConnection } from "#lib/server/db/index.ts";
import * as schema from "#lib/server/db/schema.ts";
import { isOrganizationAdmin } from "#lib/server/organizations.ts";

async function sendAuthEmail(
  platformEnv: App.Platform["env"] | undefined,
  to: string,
  subject: string,
  text: string,
) {
  if (!platformEnv?.EMAIL) throw new Error("Email delivery is unavailable.");
  await platformEnv.EMAIL.send({
    from: "Texfolia <noreply@texfolia.com>",
    to,
    subject,
    text,
  });
}

export interface AuthEnvironment {
  ORIGIN?: string;
  BETTER_AUTH_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITLAB_CLIENT_ID?: string;
  GITLAB_CLIENT_SECRET?: string;
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRO_PRICE_ID?: string;
  STRIPE_TEAM_PRICE_ID?: string;
}

export function createAuth(
  db: DbConnection,
  {
    ORIGIN,
    BETTER_AUTH_SECRET,
    GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GITLAB_CLIENT_ID,
    GITLAB_CLIENT_SECRET,
    MICROSOFT_CLIENT_ID,
    MICROSOFT_CLIENT_SECRET,
    STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET,
    STRIPE_PRO_PRICE_ID,
    STRIPE_TEAM_PRICE_ID,
  }: AuthEnvironment,
  platformEnv?: App.Platform["env"],
  cookies?: ReturnType<typeof sveltekitCookies>,
) {
  const stripeClient = createStripeClient(
    STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET,
  );
  const auth = betterAuth({
    appName: "Texfolia",
    baseURL: ORIGIN,
    secret: BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),
    databaseHooks: {
      user: {
        create: {
          async after(user): Promise<void> {
            const name = user.name.trim() || user.email.split("@")[0];
            await auth.api.createOrganization({
              body: {
                userId: user.id,
                name: `${name}'s Workspace`,
                slug: `personal-${crypto.randomUUID()}`,
                metadata: { personal: true, ownerUserId: user.id },
                keepCurrentActiveOrganization: true,
              },
            });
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
    disabledPaths: ["/token"],
    user: {
      changeEmail: {
        enabled: true,
        async sendChangeEmailConfirmation({ user, newEmail, url }) {
          await sendAuthEmail(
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
          await sendAuthEmail(
            platformEnv,
            user.email,
            "Confirm deleting your Texfolia account",
            `Confirm account deletion: ${url}`,
          );
        },
      },
    },
    socialProviders: {
      github:
        GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET
          ? { clientId: GITHUB_CLIENT_ID, clientSecret: GITHUB_CLIENT_SECRET }
          : undefined,
      google:
        GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
          ? { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET }
          : undefined,
      gitlab:
        GITLAB_CLIENT_ID && GITLAB_CLIENT_SECRET
          ? { clientId: GITLAB_CLIENT_ID, clientSecret: GITLAB_CLIENT_SECRET }
          : undefined,
      microsoft:
        MICROSOFT_CLIENT_ID && MICROSOFT_CLIENT_SECRET
          ? {
              clientId: MICROSOFT_CLIENT_ID,
              clientSecret: MICROSOFT_CLIENT_SECRET,
            }
          : undefined,
    },
    plugins: [
      organization({
        teams: { enabled: true },
        async sendInvitationEmail(data) {
          const inviteUrl = `${ORIGIN}/accept-invitation/${data.id}`;
          await sendAuthEmail(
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
          await sendAuthEmail(
            platformEnv,
            email,
            "Your Texfolia sign-in code",
            `Enter this 6-digit code to sign in to Texfolia: ${otp}`,
          );
        },
      }),
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: `${ORIGIN}/mcp`,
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
      }),
      ...(stripeClient && STRIPE_WEBHOOK_SECRET
        ? [
            betterAuthStripe({
              stripeClient,
              stripeWebhookSecret: STRIPE_WEBHOOK_SECRET,
              createCustomerOnSignUp: false,
              organization: { enabled: true },
              onEvent: (event) => handleStripeCreditEvent(db, event),
              subscription: {
                enabled: true,
                authorizeReference: async ({ user: u, referenceId }) => {
                  return isOrganizationAdmin(db, referenceId, u.id);
                },
                plans: [
                  { ...proPlan, priceId: STRIPE_PRO_PRICE_ID },
                  {
                    ...teamPlan,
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
            }),
          ]
        : []),
      ...(cookies ? [cookies] : []),
    ],
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { joins: true },
    },
  });

  return auth;
}

export type Auth = ReturnType<typeof createAuth>;
