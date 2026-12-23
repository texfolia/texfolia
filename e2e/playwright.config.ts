import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

import { defineConfig, devices } from "@playwright/test";

const origin = "http://localhost:3000";

export default defineConfig({
  outputDir: "../test-results",
  reporter: "list",
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: origin,
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
  // The production build of every Worker, with the development defaults.
  webServer: {
    command: "bunx turbo run preview --filter=web",
    cwd: "..",
    url: `${origin}/api/health`,
    env: {
      ...parseEnv(
        readFileSync(
          join(import.meta.dirname, "../apps/web/.env.example"),
          "utf8",
        ),
      ),
      ORIGIN: origin,
    },
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
});
