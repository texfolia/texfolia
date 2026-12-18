import { fileURLToPath } from "node:url";

import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { fileRoutes } from "filesystem-routing/vite";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: {
      "~/server-env": fileURLToPath(
        new URL("./src/solid-env.server.ts", import.meta.url),
      ),
    },
    dedupe: ["yjs"],
  },
  plugins: [
    cloudflare({
      viteEnvironment: {
        name: "ssr",
      },
    }),
    fileRoutes({
      types: true,
      httpMethods: true,
    }),
    solid({
      start: { middleware: "./src/middleware.ts", renderMode: "async" },
      env: true,
      ssr: true,
      serverFunctions: true,
    }),
    tailwindcss(),
  ],
  // There is no index.html to crawl, so without entries the browser discovers
  // dependencies one route at a time and each re-optimization 504s the modules
  // an open page already imported.
  optimizeDeps: {
    entries: [
      "./src/App.tsx",
      "./src/Document.tsx",
      "./src/routes/**/*.{ts,tsx}",
    ],
    exclude: ["@ui-sdk/core"],
  },
  // The worker pre-bundles its dependencies too, and the client settings above
  // don't reach it. Scan the app and route entries upfront so lazy route loads
  // don't trigger mid-render SSR re-optimization and program reloads, and keep
  // Solid JSX packages out of pre-bundling so the Solid plugin compiles them.
  environments: {
    ssr: {
      optimizeDeps: {
        entries: [
          "./src/worker.ts",
          "./src/App.tsx",
          "./src/Document.tsx",
          "./src/middleware.ts",
          "./src/routes/**/*.{ts,tsx}",
        ],
        include: [
          "solid-js",
          "@solidjs/web",
          "@solidjs/web/storage",
          "@solidjs/web/server-functions",
          "@solidjs/router/fs",
          "filesystem-routing/api",
        ],
        exclude: [
          "@ui-sdk/core",
          "@ui-sdk/solid",
          "@lucide/solid",
          "@solidjs/router",
        ],
      },
    },
  },
});
