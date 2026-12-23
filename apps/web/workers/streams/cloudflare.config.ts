import { bindings, defineConfig, exports } from "cf/config";

import { workerName } from "../../cloudflare.shared.ts";

export default defineConfig(({ mode }) => {
  const name = workerName(mode, "-streams");
  return {
    worker: {
      name,
      entrypoint: "./index.ts",
      compatibilityDate: "2026-10-31",
      compatibilityFlags: ["nodejs_compat"],
      workersDev: false,
      previewUrls: false,
      exports: { StreamObject: exports.durableObject({ storage: "sqlite" }) },
      env: {
        STREAMS: bindings.durableObject({
          worker: name,
          exportName: "StreamObject",
        }),
      },
    },
  };
});
