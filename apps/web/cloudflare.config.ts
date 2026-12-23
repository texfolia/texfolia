import { bindings, defineConfig } from "cf/config";

import {
  databaseAndStorage,
  integrations,
  isDeployed,
  workerName,
} from "./cloudflare.shared.ts";

export default defineConfig(({ mode }) => {
  const deployed = isDeployed(mode);
  return {
    worker: {
      name: workerName(mode),
      compatibilityDate: "2026-10-31",
      compatibilityFlags: ["nodejs_compat"],
      env: {
        ...databaseAndStorage(mode),
        ...integrations(mode),
        COLLABORATION: bindings.durableObject({
          exportName: "ProjectCollaboration",
          worker: workerName(mode, "-collaboration"),
        }),
        AGENTS: bindings.durableObject({
          exportName: "AgentRuns",
          worker: workerName(mode, "-runtime"),
        }),
        DURABLE_STREAMS: bindings.worker({
          worker: workerName(mode, "-streams"),
        }),
        EMAIL: bindings.sendEmail(),
        COMPILE_LIMIT: bindings.rateLimit({
          namespace: deployed ? "243" : "244",
          simple: { limit: 2, period: 10 },
        }),
        MCP_REQUESTS: bindings.rateLimit({
          namespace: deployed ? "4960" : "4961",
          simple: { limit: 120, period: 60 },
        }),
        MCP_PROJECT_CREATES: bindings.rateLimit({
          namespace: deployed ? "4962" : "4963",
          simple: { limit: 5, period: 60 },
        }),
        MCP_COMPILES: bindings.rateLimit({
          namespace: deployed ? "4964" : "4965",
          simple: { limit: 20, period: 60 },
        }),
      },
    },
  };
});
