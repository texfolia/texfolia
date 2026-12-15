import * as v from "valibot";

export default {
  server: {
    BETTER_AUTH_SECRET: v.pipe(v.string(), v.trim(), v.minLength(32)),
    BETTER_AUTH_URL: v.pipe(v.string(), v.trim(), v.url()),

    DATABASE_URL: v.pipe(
      v.string(),
      v.trim(),
      v.url(),
      v.regex(/^postgres(ql)?:\/\//i, "Expected a PostgreSQL URL"),
    ),
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: v.optional(
      v.union([v.literal(""), v.pipe(v.string(), v.url())]),
    ),

    COMPILER_URL: v.optional(
      v.pipe(
        v.string(),
        v.check(
          (value) =>
            value
              .split(",")
              .every((url) => !url.trim() || URL.canParse(url.trim())),
          "Expected a URL or comma-separated URLs",
        ),
      ),
    ),
    COMPILER_TOKEN: v.optional(v.string()),

    // Cloudflare R2
    SOURCES_BUCKET: v.optional(v.string()),
    ARTIFACTS_BUCKET: v.optional(v.string()),
    R2_ACCOUNT_ID: v.optional(v.string()),
    R2_ACCESS_KEY_ID: v.optional(v.string()),
    R2_SECRET_ACCESS_KEY: v.optional(v.string()),

    GITHUB_CLIENT_ID: v.optional(v.pipe(v.string(), v.trim())),
    GITHUB_CLIENT_SECRET: v.optional(v.pipe(v.string(), v.trim())),
    GOOGLE_CLIENT_ID: v.optional(v.pipe(v.string(), v.trim())),
    GOOGLE_CLIENT_SECRET: v.optional(v.pipe(v.string(), v.trim())),
    GITLAB_CLIENT_ID: v.optional(v.pipe(v.string(), v.trim())),
    GITLAB_CLIENT_SECRET: v.optional(v.pipe(v.string(), v.trim())),
    MICROSOFT_CLIENT_ID: v.optional(v.pipe(v.string(), v.trim())),
    MICROSOFT_CLIENT_SECRET: v.optional(v.pipe(v.string(), v.trim())),

    STRIPE_SECRET_KEY: v.optional(v.string()),
    STRIPE_WEBHOOK_SECRET: v.optional(v.string()),
    STRIPE_PRO_PRICE_ID: v.optional(v.string()),
    STRIPE_TEAM_PRICE_ID: v.optional(v.string()),

    CLOUDFLARE_ACCOUNT_ID: v.optional(v.string()),
    CLOUDFLARE_AI_GATEWAY_ID: v.optional(v.string()),
    CLOUDFLARE_AI_API_TOKEN: v.optional(v.string()),
  },
  client: {},
};
