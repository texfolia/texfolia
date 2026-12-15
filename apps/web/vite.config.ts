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
  optimizeDeps: {
    exclude: ["@ui-sdk/core"],
  },
  // The worker pre-bundles its dependencies too, and the client settings above
  // don't reach it. @ui-sdk/solid ships JSX that only the Solid plugin compiles.
  environments: {
    ssr: {
      optimizeDeps: {
        exclude: ["@ui-sdk/core", "@ui-sdk/solid"],
      },
    },
  },
});
