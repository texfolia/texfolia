import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { mcp } from "@better-auth/mcp";
import { stripe as betterAuthStripe } from "@better-auth/stripe";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";
import { organization } from "better-auth/plugins/organization";
import { env } from "cloudflare:workers";

import { getStripeClient } from "#lib/server/billing/stripe-client.ts";
import {
  assertBillingScope,
  assertPlanPrice,
  handleStripeCreditEvent,
  syncOrganizationSeats,
} from "#lib/server/billing/stripe.ts";
import type { Db } from "#lib/server/db/index.ts";
import * as schema from "#lib/server/db/schema.ts";
import { isOrganizationAdmin } from "#lib/server/organizations.ts";
import {
  accessChanged,
  discardOrganization,
  organizationAccessChanged,
  projectsOpenTo,
} from "#lib/server/projects/membership.ts";

async function sendAuthEmail(to: string, subject: string, text: string) {
  if (!env.EMAIL) throw new Error("Email delivery is unavailable.");
  await env.EMAIL.send({
    from: "Texfolia <noreply@texfolia.com>",
    to,
    subject,
    text,
  });
}

/** The providers whose credentials this environment has. */
function socialProviders() {
  const {
    GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET,
    GITLAB_CLIENT_ID,
    GITLAB_CLIENT_SECRET,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    MICROSOFT_CLIENT_ID,
    MICROSOFT_CLIENT_SECRET,
  } = env;
  return {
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
  };
}

/** `plugins` are those that only the web request handler can provide. */
export function createAuth(db: Db, plugins: BetterAuthPlugin[] = []) {
  const {
    BETTER_AUTH_SECRET,
    ORIGIN,
    STRIPE_PRO_PRICE_ID,
    STRIPE_TEAM_PRICE_ID,
    STRIPE_WEBHOOK_SECRET,
  } = env;
  const stripeClient = getStripeClient();
  let openProjects: string[] = [];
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
        const plan = assertBillingScope(ctx);
        if (plan && stripeClient)
          await assertPlanPrice(
            stripeClient,
            plan,
            plan === "pro" ? STRIPE_PRO_PRICE_ID : STRIPE_TEAM_PRICE_ID,
          );
      }),
      after: createAuthMiddleware(async (ctx) => {
        // Leaving is the one membership change without an organization hook.
        if (
          ctx.path === "/organization/leave" &&
          !(ctx.context.returned instanceof Error)
        ) {
          const { organizationId } = ctx.body;
          await organizationAccessChanged(db, organizationId);
          if (stripeClient && STRIPE_TEAM_PRICE_ID)
            await syncOrganizationSeats(
              db,
              stripeClient,
              organizationId,
              STRIPE_TEAM_PRICE_ID,
            ).catch(console.error);
        }
      }),
    },
    disabledPaths: ["/token"],
    user: {
      changeEmail: {
        enabled: true,
        async sendChangeEmailConfirmation({ user, newEmail, url }) {
          await sendAuthEmail(
            user.email,
            "Confirm your new Texfolia email",
            `Confirm changing your email to ${newEmail}: ${url}`,
          );
        },
      },
      deleteUser: {
        enabled: true,
        async beforeDelete({ id }) {
          openProjects = await projectsOpenTo(db, id);
        },
        async afterDelete() {
          await accessChanged(db, openProjects);
        },
        async sendDeleteAccountVerification({ user, url }) {
          await sendAuthEmail(
            user.email,
            "Confirm deleting your Texfolia account",
            `Confirm account deletion: ${url}`,
          );
        },
      },
    },
    socialProviders: socialProviders(),
    plugins: [
      organization({
        teams: { enabled: true },
        organizationHooks: {
          afterAddMember: ({ organization }) =>
            organizationAccessChanged(db, organization.id),
          afterRemoveMember: ({ organization }) =>
            organizationAccessChanged(db, organization.id),
          afterUpdateMemberRole: ({ organization }) =>
            organizationAccessChanged(db, organization.id),
          afterAddTeamMember: ({ organization }) =>
            organizationAccessChanged(db, organization.id),
          afterRemoveTeamMember: ({ organization }) =>
            organizationAccessChanged(db, organization.id),
          afterDeleteTeam: ({ organization }) =>
            organizationAccessChanged(db, organization.id),
          beforeDeleteOrganization: ({ organization }) =>
            discardOrganization(db, organization.id),
        },
        async sendInvitationEmail(data) {
          const inviteUrl = `${ORIGIN}/accept-invitation/${data.id}`;
          await sendAuthEmail(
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
            }),
          ]
        : []),
      ...plugins,
    ],
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { joins: true },
    },
  });

  return auth;
}

export type Auth = ReturnType<typeof createAuth>;
