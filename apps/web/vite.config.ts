import { rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { svelteDevtools } from "@sveltejs/vite-devtools-svelte";
import tailwindcss from "@tailwindcss/vite";
import { mdsvex } from "mdsvex";
import { build, defineConfig, searchForWorkspaceRoot } from "vite";

const cloudflare = adapter({ remoteBindings: process.env.CI !== "true" });
const workerBundle = new URL(
  "./.cloudflare/output/v1/workers/default/bundle/",
  import.meta.url,
);

export default defineConfig({
  server: {
    fs: {
      allow: [
        searchForWorkspaceRoot(import.meta.dirname),
        fileURLToPath(
          new URL("../../packages/lint/dist/wasm", import.meta.url),
        ),
        fileURLToPath(new URL("../../packages/fmt/dist/wasm", import.meta.url)),
      ],
    },
  },
  plugins: [
    svelteDevtools(),
    mdsvex(),
    tailwindcss(),
    sveltekit({
      experimental: { remoteFunctions: true },
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      adapter: {
        ...cloudflare,
        async adapt(builder) {
          await cloudflare.adapt(builder);
          const kitEnvConfig = fileURLToPath(
            new URL(
              "./.svelte-kit/generated/build/env/config.js",
              import.meta.url,
            ),
          );
          const oauthWorker = fileURLToPath(
            new URL("./src/lib/server/mcp/oauth-worker.ts", import.meta.url),
          );
          await build({
            configFile: false,
            root: import.meta.dirname,
            plugins: [
              {
                name: "oauth-kit-env",
                resolveId(id) {
                  if (id === "virtual:oauth-client")
                    return "\0virtual:oauth-client";
                },
                load(id) {
                  if (id !== "\0virtual:oauth-client") return;
                  return `import { set_env } from ${JSON.stringify(kitEnvConfig)};
let loaded;
export async function handleOAuthClientRequest(request, env) {
  set_env(env);
  loaded ??= import(${JSON.stringify(oauthWorker)});
  return (await loaded).handleOAuthClientRequest(request);
}`;
                },
              },
            ],
            resolve: {
              alias: {
                "$app/env/private": fileURLToPath(
                  new URL(
                    "./.svelte-kit/generated/build/env/private/server.js",
                    import.meta.url,
                  ),
                ),
                "$app/server": "@sveltejs/kit/internal/server",
              },
            },
            ssr: {
              noExternal: true,
              resolve: { conditions: ["workerd", "worker", "module"] },
            },
            build: {
              ssr: true,
              outDir: fileURLToPath(workerBundle),
              emptyOutDir: false,
              rolldownOptions: {
                input: {
                  collaboration: "src/lib/server/collaboration/room.ts",
                  "oauth-client": "virtual:oauth-client",
                  "storage-billing": "src/lib/server/billing/storage-worker.ts",
                },
                platform: "neutral",
                external: ["cloudflare:workers"],
                output: {
                  entryFileNames: "[name].js",
                  // pg requires Node built-ins from CommonJS, and Worker modules have no file URL.
                  banner:
                    'import { createRequire } from "node:module"; const require = createRequire("/");',
                },
              },
            },
          });
          const entry = new URL("index.js", workerBundle);
          await rename(entry, new URL("sveltekit.js", workerBundle));
          await writeFile(
            entry,
            `
import worker from "./sveltekit.js";
import { handleOAuthClientRequest } from "./oauth-client.js";
import { settleStorageUsage } from "./storage-billing.js";
export { ProjectCollaboration } from "./collaboration.js";

export default {
  ...worker,
  scheduled: settleStorageUsage,
  async fetch(request, env, context) {
    // SvelteKit requires Origin on form POSTs before invoking its hooks.
    return (await handleOAuthClientRequest(request, env)) ?? worker.fetch(request, env, context);
  }
};
`,
          );
        },
      },
    }),
  ],
  devtools: { apply: "serve", clientAuth: true },
});
