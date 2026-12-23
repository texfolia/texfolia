import { defineEnvVars } from "@sveltejs/kit/env";
import * as v from "valibot";

const optionalString = v.optional(v.string());
const requiredString = v.pipe(v.string(), v.nonEmpty());

export const variables = defineEnvVars({
  DATABASE_URL: {
    description: "The database connection string.",
    schema: optionalString,
  },
  ORIGIN: {
    description: "The app origin (base URL), e.g. `http://localhost:5173`.",
    schema: requiredString,
  },
  BETTER_AUTH_SECRET: {
    description: "Secret used to sign auth tokens.",
    schema: requiredString,
  },
  COMPILER_URL: {
    description: "LaTeX compiler service URL.",
    schema: requiredString,
  },
  COMPILER_TOKEN: {
    description: "Shared token for the LaTeX compiler service.",
    schema: requiredString,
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
  AGENT_MARKUP_PERCENT: {
    description: "Percentage added to Workers AI provider token rates.",
    schema: v.optional(
      v.pipe(
        v.string(),
        v.decimal(),
        v.transform(Number),
        v.minValue(0),
        v.maxValue(100),
      ),
      "20",
    ),
  },
  CLOUDFLARE_ACCOUNT_ID: {
    description: "Cloudflare account ID for Workers AI.",
    schema: optionalString,
  },
  CLOUDFLARE_AI_API_TOKEN: {
    description: "Cloudflare API token with Workers AI access.",
    schema: optionalString,
  },
  CLOUDFLARE_API_URL: {
    description: "Cloudflare API base URL. Local tests point it at a fixture.",
    schema: v.optional(
      v.pipe(v.string(), v.url()),
      "https://api.cloudflare.com/client/v4",
    ),
  },
});
