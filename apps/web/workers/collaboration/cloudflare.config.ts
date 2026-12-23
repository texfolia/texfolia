import { bindings, defineConfig, exports } from "cf/config";

import {
  databaseAndStorage,
  integrations,
  workerName,
} from "../../cloudflare.shared.ts";

export default defineConfig(({ mode }) => ({
  worker: {
    name: workerName(mode, "-collaboration"),
    entrypoint: mode === "development" ? "./dev.ts" : "./index.ts",
    compatibilityDate: "2026-10-31",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: false,
    previewUrls: false,
    exports: {
      ProjectCollaboration: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ...databaseAndStorage(mode),
      // The development entry signs people in, which the web Worker does later.
      ...(mode === "development" && {
        ...integrations(mode),
        COLLABORATION: bindings.durableObject({
          exportName: "ProjectCollaboration",
          worker: workerName(mode, "-collaboration"),
        }),
      }),
    },
  },
}));
