import { bindings } from "cf/config";
import { loadEnv } from "vite";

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
  "STRIPE_TEAM_PRICE_ID",
  "AGENT_MARKUP_PERCENT",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_AI_API_TOKEN",
] as const;

/** Local ports, fixed because all of the Workers start at once. */
export const localPorts = {
  collaboration: 5181,
  runtime: 5182,
  streams: 5183,
};

/** Names shared by the web Worker and the internal Workers it binds to. */
export function workerName(mode: string | undefined, suffix = "") {
  return `texfolia-web${mode === "staging" ? "-staging" : ""}${suffix}`;
}

export function isDeployed(mode: string | undefined) {
  return mode === "staging" || mode === "production";
}

export function databaseAndStorage(mode: string | undefined) {
  const env = loadEnv(mode ?? "development", import.meta.dirname, "");
  return {
    DATABASE_URL: bindings.secret(),
    HYPERDRIVE: bindings.hyperdrive({
      id:
        mode === "staging"
          ? "<staging-hyperdrive-id>"
          : "<production-hyperdrive-id>",
      dev: {
        connectionString:
          env.DATABASE_URL ??
          "postgres://postgres:postgres@localhost:5432/postgres",
      },
    }),
    S3_ENDPOINT: bindings.secret(),
    S3_REGION: bindings.secret(),
    S3_FORCE_PATH_STYLE: bindings.secret(),
    S3_ACCESS_KEY_ID: bindings.secret(),
    S3_SECRET_ACCESS_KEY: bindings.secret(),
    SOURCES_BUCKET: bindings.secret(),
    ARTIFACTS_BUCKET: bindings.secret(),
  };
}

/**
 * A declared secret must exist before a Worker deploys, so the optional
 * integrations are declared only where the environment configures them.
 * `src/env.ts` documents each one.
 */
export function integrations(mode: string | undefined) {
  const env = loadEnv(mode ?? "development", import.meta.dirname, "");
  return {
    ORIGIN: bindings.secret(),
    BETTER_AUTH_SECRET: bindings.secret(),
    COMPILER_URL: bindings.secret(),
    COMPILER_TOKEN: bindings.secret(),
    ...(Object.fromEntries(
      optionalSecrets
        .filter((name) => env[name])
        .map((name) => [name, bindings.secret()]),
    ) as Partial<
      Record<
        (typeof optionalSecrets)[number],
        ReturnType<typeof bindings.secret>
      >
    >),
  };
}
