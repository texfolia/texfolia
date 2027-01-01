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
import { handleStripeCreditEvent } from "#lib/server/billing/stripe.ts";
import {
  assertTeamPlan,
  paySeatToJoin,
  syncSeats,
} from "#lib/server/billing/subscriptions.ts";
import type { Db } from "#lib/server/db/index.ts";
import * as schema from "#lib/server/db/schema.ts";
import {
  isOrganizationAdmin,
  listUserOrganizations,
} from "#lib/server/organizations.ts";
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
    STRIPE_PRO_ANNUAL_PRICE_ID,
    STRIPE_TEAM_PRICE_ID,
    STRIPE_TEAM_ANNUAL_PRICE_ID,
    STRIPE_WEBHOOK_SECRET,
  } = env;
  const stripeClient = getStripeClient();
  /** Counts the seats again once membership has changed, which already stands. */
  const membersChanged = async (organizationId: string) => {
    if (stripeClient)
      await syncSeats(db, stripeClient, organizationId).catch(console.error);
  };
  let openProjects: string[] = [];
  let organizationsLeft: string[] = [];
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
    // The tokens can push to people's repositories.
    account: { encryptOAuthTokens: true },
    session: {
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        // Leaving is the one membership change without an organization hook.
        if (
          ctx.path === "/organization/leave" &&
          !(ctx.context.returned instanceof Error)
        ) {
          const { organizationId } = ctx.body;
          await membersChanged(organizationId);
          await organizationAccessChanged(db, organizationId);
        }
      }),
    },
    // `openStripe` sells plans, once it has checked the price and the seats, and
    // opens Stripe's portal to cancel them.
    disabledPaths: [
      "/token",
      "/subscription/upgrade",
      "/subscription/cancel",
      "/subscription/restore",
    ],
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
          organizationsLeft = (await listUserOrganizations(db, id)).map(
            ({ id }) => id,
          );
        },
        async afterDelete() {
          for (const id of organizationsLeft) await membersChanged(id);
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
        // An organization starts without a plan, so it cannot start with a team.
        teams: {
          enabled: true,
          defaultTeam: { enabled: false },
          allowRemovingAllTeams: true,
        },
        organizationHooks: {
          beforeCreateInvitation: ({ organization }) =>
            assertTeamPlan(db, organization.id),
          beforeCreateTeam: ({ organization }) =>
            assertTeamPlan(db, organization.id),
          beforeAddTeamMember: ({ organization }) =>
            assertTeamPlan(db, organization.id),
          async beforeAcceptInvitation({ organization }) {
            if (stripeClient)
              await paySeatToJoin(db, stripeClient, organization);
            await assertTeamPlan(db, organization.id);
          },
          afterAcceptInvitation: ({ organization }) =>
            membersChanged(organization.id),
          afterAddMember: ({ organization }) =>
            organizationAccessChanged(db, organization.id),
          async afterRemoveMember({ organization }) {
            await membersChanged(organization.id);
            await organizationAccessChanged(db, organization.id);
          },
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
                  {
                    name: "pro",
                    priceId: STRIPE_PRO_PRICE_ID,
                    annualDiscountPriceId: STRIPE_PRO_ANNUAL_PRICE_ID,
                  },
                  // A `seatPriceId` would have the plugin manage the seats. It
                  // treats monthly and annual plans alike, so `syncSeats` does.
                  {
                    name: "team",
                    priceId: STRIPE_TEAM_PRICE_ID,
                    annualDiscountPriceId: STRIPE_TEAM_ANNUAL_PRICE_ID,
                  },
                ],
                // Members may have joined during checkout, or while a payment
                // was overdue.
                onSubscriptionComplete: ({ subscription }) =>
                  syncSeats(db, stripeClient, subscription.referenceId),
                onSubscriptionUpdate: ({ subscription }) =>
                  syncSeats(db, stripeClient, subscription.referenceId),
                getCheckoutSessionParams: ({ subscription: sub }) => ({
                  params: {
                    payment_method_types: ["card"],
                    custom_text: {
                      submit: {
                        message:
                          "Your plan renews until you cancel it. Cancelled plans are not refunded. You keep access until the period that you paid for ends.",
                      },
                    },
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
