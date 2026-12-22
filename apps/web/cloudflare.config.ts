import {
  bindings,
  defineConfig,
  exports as workerExports,
  triggers,
} from "cf/config";

export default defineConfig(({ mode }) => {
  const isStaging = mode === "staging";
  const isLocal = !isStaging && mode !== "production";

  const name = isStaging ? "texfolia-web-staging" : "texfolia-web";
  const hasWorkerBundle = mode === "production" || isStaging;
  return {
    worker: {
      name,
      ...(hasWorkerBundle && {
        triggers: [triggers.scheduled({ schedule: "0 * * * *" })],
        exports: {
          ProjectCollaboration: workerExports.durableObject({
            storage: "sqlite",
          }),
        },
      }),
      compatibilityDate: "2026-10-31",
      compatibilityFlags: ["nodejs_compat"],
      env: {
        ...(hasWorkerBundle && { AI: bindings.ai({ dev: { remote: false } }) }),
        ...(isLocal &&
          process.env.AI_BASE_URL && {
            AI_FIXTURE_URL: bindings.text(process.env.AI_BASE_URL),
          }),
        ORIGIN: bindings.secret(),
        BETTER_AUTH_SECRET: bindings.secret(),
        DATABASE_URL: bindings.secret(),
        COMPILER_URL: bindings.secret(),
        COMPILER_TOKEN: bindings.secret(),
        R2_ACCOUNT_ID: bindings.secret(),
        R2_ACCESS_KEY_ID: bindings.secret(),
        R2_SECRET_ACCESS_KEY: bindings.secret(),
        SOURCES_BUCKET: bindings.secret(),
        ARTIFACTS_BUCKET: bindings.secret(),
        SOURCES: bindings.r2({
          name: isLocal ? "texfolia-sources-local" : "texfolia-sources",
        }),
        BUILD_ARTIFACTS: bindings.r2({
          name: isLocal
            ? "texfolia-compilations-local"
            : "texfolia-compilations",
        }),
        ...(hasWorkerBundle && {
          COLLABORATION: bindings.durableObject({
            exportName: "ProjectCollaboration",
            worker: name,
          }),
        }),
        HYPERDRIVE: bindings.hyperdrive({
          id: isStaging
            ? "<staging-hyperdrive-id>"
            : "<production-hyperdrive-id>",
          dev: {
            connectionString:
              process.env.DATABASE_URL ??
              "postgres://postgres:postgres@localhost:5432/postgres",
          },
        }),
        EMAIL: bindings.sendEmail(),
        REFERENCE_LOOKUPS: bindings.rateLimit({
          namespace: "1001",
          simple: { limit: 30, period: 60 },
        }),
        SHARING_EMAILS: bindings.rateLimit({
          namespace: isLocal ? "1003" : "1002",
          simple: { limit: 10, period: 60 },
        }),
        COMPILE_LIMIT: bindings.rateLimit({
          namespace: isLocal ? "244" : "243",
          simple: { limit: 2, period: 10 },
        }),
        MCP_REQUESTS: bindings.rateLimit({
          namespace: isLocal ? "4961" : "4960",
          simple: { limit: 120, period: 60 },
        }),
        MCP_PROJECT_CREATES: bindings.rateLimit({
          namespace: isLocal ? "4963" : "4962",
          simple: { limit: 5, period: 60 },
        }),
        MCP_COMPILES: bindings.rateLimit({
          namespace: isLocal ? "4965" : "4964",
          simple: { limit: 20, period: 60 },
        }),
      },
    },
  };
});
