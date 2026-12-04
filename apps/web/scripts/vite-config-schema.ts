import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import type { Plugin } from "vite";

const require = createRequire(import.meta.url);
const schemaPath =
  require.resolve("@texfolia/latex/schemas/texfolia.schema.json");

/**
 * Serves texfolia.toml's JSON Schema at /schema.json, its `$id`, so
 * `#:schema https://texfolia.com/schema.json` works in editors. The file is
 * @texfolia/latex's, emitted as a static asset rather than copied here.
 */
export function configSchema(): Plugin {
  return {
    name: "texfolia-config-schema",
    configureServer(server) {
      server.middlewares.use("/schema.json", (_request, response) => {
        response.setHeader("Content-Type", "application/schema+json");
        response.end(readFileSync(schemaPath));
      });
    },
    generateBundle() {
      // The client build's output is what Workers serves as static assets.
      if (this.environment.name !== "client") return;
      this.emitFile({
        type: "asset",
        fileName: "schema.json",
        source: readFileSync(schemaPath),
      });
    },
  };
}
