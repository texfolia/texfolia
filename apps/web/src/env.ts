import { defineEnvVars } from "@sveltejs/kit/env";
import * as v from "valibot";

const optionalString = v.optional(v.string(), "");

export const variables = defineEnvVars({
  DATABASE_URL: {
    description: "The database connection string.",
    schema: optionalString,
  },
  ORIGIN: {
    description: "The app origin (base URL), e.g. `http://localhost:5173`.",
    schema: optionalString,
  },
  BETTER_AUTH_SECRET: {
    description: "Secret used to sign auth tokens.",
    schema: optionalString,
  },
  COMPILER_URL: {
    description: "LaTeX compiler service URL.",
    schema: optionalString,
  },
  COMPILER_TOKEN: {
    description: "Shared token for the LaTeX compiler service.",
    schema: optionalString,
  },
  R2_ACCOUNT_ID: {
    description: "R2 account ID or local S3 endpoint URL.",
    schema: optionalString,
  },
  R2_ACCESS_KEY_ID: {
    description: "S3/R2 access key ID.",
    schema: optionalString,
  },
  R2_SECRET_ACCESS_KEY: {
    description: "S3/R2 secret access key.",
    schema: optionalString,
  },
  SOURCES_BUCKET: {
    description: "R2/S3 bucket name for project sources.",
    schema: optionalString,
  },
  ARTIFACTS_BUCKET: {
    description: "R2/S3 bucket name for compile artifacts.",
    schema: optionalString,
  },
  GITHUB_CLIENT_ID: {
    description: "GitHub OAuth client ID.",
    schema: optionalString,
  },
  GITHUB_CLIENT_SECRET: {
    description: "GitHub OAuth client secret.",
    schema: optionalString,
  },
  GOOGLE_CLIENT_ID: {
    description: "Google OAuth client ID.",
    schema: optionalString,
  },
  GOOGLE_CLIENT_SECRET: {
    description: "Google OAuth client secret.",
    schema: optionalString,
  },
  GITLAB_CLIENT_ID: {
    description: "GitLab OAuth client ID.",
    schema: optionalString,
  },
  GITLAB_CLIENT_SECRET: {
    description: "GitLab OAuth client secret.",
    schema: optionalString,
  },
  MICROSOFT_CLIENT_ID: {
    description: "Microsoft OAuth client ID.",
    schema: optionalString,
  },
  MICROSOFT_CLIENT_SECRET: {
    description: "Microsoft OAuth client secret.",
    schema: optionalString,
  },
  STRIPE_SECRET_KEY: {
    description: "Stripe secret key.",
    schema: optionalString,
  },
  STRIPE_WEBHOOK_SECRET: {
    description: "Stripe webhook signing secret.",
    schema: optionalString,
  },
  STRIPE_PRO_PRICE_ID: {
    description: "Stripe Pro price ID.",
    schema: optionalString,
  },
  STRIPE_TEAM_PRICE_ID: {
    description: "Stripe Team price ID.",
    schema: optionalString,
  },
  CLOUDFLARE_ACCOUNT_ID: {
    description: "Cloudflare account ID for AI Gateway.",
    schema: optionalString,
  },
  CLOUDFLARE_AI_GATEWAY_ID: {
    description: "Cloudflare AI Gateway ID.",
    schema: optionalString,
  },
  CLOUDFLARE_AI_API_TOKEN: {
    description: "Cloudflare AI Gateway API token.",
    schema: optionalString,
  },
});
