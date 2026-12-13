import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { fileRoutes } from "filesystem-routing/vite";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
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
    }),
    solid({
      start: true,
      ssr: true,
      serverFunctions: true,
    }),
    tailwindcss(),
  ],
  optimizeDeps: {
    exclude: ["@ui-sdk/core"],
  },
});
