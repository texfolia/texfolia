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
  // The production build from `bun run build`, with the development defaults
  // and the Workers AI fixture from agent.spec.ts.
  webServer: {
    command:
      'bun run preview --ip localhost --port 3000 --env-file "$PWD/.env.example" --env-file "$PWD/../../e2e/.env.example"',
    cwd: "../apps/web",
    url: `${origin}/api/health`,
    reuseExistingServer: !process.env.CI,
  },
});
