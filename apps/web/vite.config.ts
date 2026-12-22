import { rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { svelteDevtools } from "@sveltejs/vite-devtools-svelte";
import tailwindcss from "@tailwindcss/vite";
import { mdsvex } from "mdsvex";
import { build, defineConfig, searchForWorkspaceRoot } from "vite";

import { OAUTH_CLIENT_POST_PATHS } from "./src/lib/server/mcp/oauth-paths.ts";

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
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      adapter: {
        ...cloudflare,
        async adapt(builder) {
          await cloudflare.adapt(builder);
          // Compile the room separately so SvelteKit's Node route analysis
          // never needs to instantiate Cloudflare's DurableObject base class.
          await build({
            configFile: false,
            root: import.meta.dirname,
            ssr: {
              noExternal: true,
              resolve: { conditions: ["workerd", "worker", "module"] },
            },
            build: {
              ssr: "src/lib/server/collaboration/room.ts",
              outDir: fileURLToPath(workerBundle),
              emptyOutDir: false,
              rolldownOptions: {
                platform: "neutral",
                external: ["cloudflare:workers"],
                output: { entryFileNames: "collaboration.js" },
              },
            },
          });
          const entry = new URL("index.js", workerBundle);
          await rename(entry, new URL("sveltekit.js", workerBundle));
          // SvelteKit checks form origins before hooks, including OAuth client requests without browser cookies.
          await writeFile(
            entry,
            `
import worker from "./sveltekit.js";
export { ProjectCollaboration } from "./collaboration.js";

const oauthClientPosts = new Set(${JSON.stringify(OAUTH_CLIENT_POST_PATHS)});

export default {
  ...worker,
  fetch(request, env, context) {
    const url = new URL(request.url);
    if (request.method === "POST" && oauthClientPosts.has(url.pathname) &&
        !request.headers.has("origin") && !request.headers.has("cookie")) {
      const headers = new Headers(request.headers);
      headers.set("Origin", url.origin);
      request = new Request(request, { headers });
    }
    return worker.fetch(request, env, context);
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
