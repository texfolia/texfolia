import { defineConfig } from "cf/config";

export default defineConfig(({ mode }) => ({
  worker: {
    name: mode === "production" ? "texfolia-docs" : "texfolia-docs-local",
    compatibilityDate: "2026-10-31",
    assets: { notFoundHandling: "404-page" },
    domains: mode === "production" ? ["docs.texfolia.com"] : [],
    observability: {
      logs: { enabled: true, headSamplingRate: 1 },
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
}));
