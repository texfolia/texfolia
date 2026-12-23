import { bindings, defineConfig, exports, triggers } from "cf/config";

import {
  databaseAndStorage,
  integrations,
  isDeployed,
  workerName,
} from "../../cloudflare.shared.ts";

export default defineConfig(({ mode }) => ({
  worker: {
    name: workerName(mode, "-runtime"),
    entrypoint: "./index.ts",
    compatibilityDate: "2026-10-31",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: false,
    previewUrls: false,
    triggers: [triggers.scheduled({ schedule: "0 * * * *" })],
    exports: { AgentRuns: exports.durableObject({ storage: "sqlite" }) },
    env: {
      ...databaseAndStorage(mode),
      ...integrations(mode),
      ...(isDeployed(mode) && { AI: bindings.ai() }),
      COLLABORATION: bindings.durableObject({
        exportName: "ProjectCollaboration",
        worker: workerName(mode, "-collaboration"),
      }),
      DURABLE_STREAMS: bindings.worker({
        worker: workerName(mode, "-streams"),
      }),
    },
  },
}));
