import { bindings, defineConfig, exports, triggers } from "cf/config";
import { loadEnv } from "vite";

import * as entrypoint from "./src/server.ts" with { type: "cf-worker" };

const optionalSecrets = [
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GITLAB_CLIENT_ID",
  "GITLAB_CLIENT_SECRET",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_PRO_PRICE_ID",
  "STRIPE_PRO_ANNUAL_PRICE_ID",
  "STRIPE_TEAM_PRICE_ID",
  "STRIPE_TEAM_ANNUAL_PRICE_ID",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_AI_API_TOKEN",
  "SEMANTIC_SCHOLAR_API_KEY",
] as const;

/**
 * A declared secret must exist before the Worker deploys, so the optional
 * integrations are declared only where the environment configures them.
 */
function configuredSecrets(env: Record<string, string>) {
  return Object.fromEntries(
    optionalSecrets
      .filter((name) => env[name])
      .map((name) => [name, bindings.secret()]),
  ) as Partial<
    Record<(typeof optionalSecrets)[number], ReturnType<typeof bindings.secret>>
  >;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode ?? "development", import.meta.dirname, "");
  const staging = mode === "staging";
  const deployed = staging || mode === "production";
  const name = staging ? "texfolia-web-staging" : "texfolia-web";
  return {
    worker: {
      name,
      entrypoint,
      compatibilityDate: "2026-10-31",
      compatibilityFlags: ["nodejs_compat"],
      // Settles usage billing and collects garbage.
      triggers: [triggers.scheduled({ schedule: "0 * * * *" })],
      exports: {
        ProjectCollaboration: exports.durableObject({ storage: "sqlite" }),
        AgentRuns: exports.durableObject({ storage: "sqlite" }),
        StreamObject: exports.durableObject({ storage: "sqlite" }),
      },
      env: {
        // `@durable-streams/server-cloudflare` looks its objects up by this name.
        STREAMS: bindings.durableObject({
          worker: name,
          exportName: "StreamObject",
        }),
        // Without it, agents use the account's REST API.
        ...(deployed && { AI: bindings.ai() }),
        EMAIL: bindings.sendEmail(),
        HYPERDRIVE: bindings.hyperdrive({
          id: staging
            ? "<staging-hyperdrive-id>"
            : "<production-hyperdrive-id>",
          dev: {
            connectionString:
              env.DATABASE_URL ??
              "postgres://postgres:postgres@localhost:5432/postgres",
          },
        }),
        COMPILE_LIMIT: bindings.rateLimit({
          namespace: deployed ? "243" : "244",
          simple: { limit: 2, period: 10 },
        }),
        MCP_REQUESTS: bindings.rateLimit({
          namespace: deployed ? "4960" : "4961",
          simple: { limit: 120, period: 60 },
        }),
        MCP_PROJECT_CREATES: bindings.rateLimit({
          namespace: deployed ? "4962" : "4963",
          simple: { limit: 5, period: 60 },
        }),
        MCP_COMPILES: bindings.rateLimit({
          namespace: deployed ? "4964" : "4965",
          simple: { limit: 20, period: 60 },
        }),
        DATABASE_URL: bindings.secret(),
        ORIGIN: bindings.secret(),
        BETTER_AUTH_SECRET: bindings.secret(),
        COMPILER_URL: bindings.secret(),
        COMPILER_TOKEN: bindings.secret(),
        S3_ENDPOINT: bindings.secret(),
        S3_REGION: bindings.secret(),
        S3_FORCE_PATH_STYLE: bindings.secret(),
        S3_ACCESS_KEY_ID: bindings.secret(),
        S3_SECRET_ACCESS_KEY: bindings.secret(),
        SOURCES_BUCKET: bindings.secret(),
        ARTIFACTS_BUCKET: bindings.secret(),
        ...configuredSecrets(env),
      },
    },
  };
});
