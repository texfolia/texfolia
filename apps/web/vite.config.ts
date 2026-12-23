import { fileURLToPath } from "node:url";

import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { svelteDevtools } from "@sveltejs/vite-devtools-svelte";
import tailwindcss from "@tailwindcss/vite";
import { mdsvex } from "mdsvex";
import { defineConfig, searchForWorkspaceRoot } from "vite";

import { localPorts } from "./cloudflare.shared.ts";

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
    // SvelteKit's development server cannot upgrade a connection to a WebSocket.
    proxy: {
      "/api/collaboration": {
        target: `http://localhost:${localPorts.collaboration}`,
        ws: true,
      },
    },
  },
  // The built Worker upgrades its own connections.
  preview: { proxy: {} },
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
      // `src/lib/server/csrf.ts` checks the origin of forms instead.
      csrf: { trustedOrigins: ["*"] },
      adapter: adapter(),
    }),
  ],
  devtools: { apply: "serve", clientAuth: true },
});
