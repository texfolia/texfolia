import { fileURLToPath } from "node:url";

import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin, searchForWorkspaceRoot } from "vite";

const isServerCondition = (condition: string) => condition !== "browser";

/**
 * Cloudflare resolves the `browser` export condition in Workers, under which
 * the AWS SDK mixes incompatible builds.
 */
const serverConditions: Plugin = {
  name: "texfolia-server-conditions",
  apply: (_, { isPreview }) => !isPreview,
  config: {
    order: "post",
    handler({ environments }) {
      const { resolve, optimizeDeps } = environments!.ssr!;
      resolve!.conditions = resolve!.conditions!.filter(isServerCondition);
      const dependencies = optimizeDeps!.rolldownOptions!.resolve!;
      dependencies.conditionNames =
        dependencies.conditionNames!.filter(isServerCondition);
    },
  },
};

/** Finds every dependency at the start, not at the first visit to a page. */
const optimizeDeps = {
  entries: ["src/server.ts", "src/routes/**/*.{ts,tsx}", "src/**/*.worker.ts"],
};

export default defineConfig({
  optimizeDeps,
  environments: { ssr: { optimizeDeps } },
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
    cloudflare(),
    serverConditions,
    tailwindcss(),
    tanstackStart(),
    react(),
  ],
});
