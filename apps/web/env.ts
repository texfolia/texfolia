import * as v from "valibot";

const optionalString = v.optional(v.string());
const optionalUrl = v.optional(
  v.union([v.literal(""), v.pipe(v.string(), v.url())]),
);

export default {
  server: {
    BETTER_AUTH_SECRET: v.pipe(v.string(), v.minLength(32)),
    BETTER_AUTH_URL: v.pipe(v.string(), v.url()),

    DATABASE_URL: optionalUrl,
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: optionalUrl,

    COMPILER_URL: optionalUrl,
    COMPILER_TOKEN: optionalString,

    // Cloudflare R2
    R2_ACCOUNT_ID: optionalString,
    R2_ACCESS_KEY_ID: optionalString,
    R2_SECRET_ACCESS_KEY: optionalString,

    EMAIL_FROM: optionalString,

    GITHUB_CLIENT_ID: optionalString,
    GITHUB_CLIENT_SECRET: optionalString,
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    GITLAB_CLIENT_ID: optionalString,
    GITLAB_CLIENT_SECRET: optionalString,
    MICROSOFT_CLIENT_ID: optionalString,
    MICROSOFT_CLIENT_SECRET: optionalString,

    STRIPE_PUBLISHABLE_KEY: optionalString,
    STRIPE_SECRET_KEY: optionalString,
    STRIPE_WEBHOOK_SECRET: optionalString,
    STRIPE_PRO_PRICE_ID: optionalString,
    STRIPE_TEAM_PRICE_ID: optionalString,
    STRIPE_AUTOMATIC_TAX: v.optional(v.picklist(["", "true", "false"])),
    STRIPE_AI_PRICE_ID: optionalString,
    STRIPE_AI_METER_EVENT_NAME: optionalString,
    PREPAID_USAGE_PRICING: optionalString,

    CLOUDFLARE_ACCOUNT_ID: optionalString,
    CLOUDFLARE_AI_GATEWAY_ID: optionalString,
    CLOUDFLARE_AI_API_TOKEN: optionalString,
  },
  client: {},
};
