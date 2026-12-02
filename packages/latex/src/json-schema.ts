import { toJsonSchema } from "@valibot/to-json-schema";

import { configSchema } from "./config.js";
import { diagnosticSchema } from "./diagnostics.js";

/** The JSON Schemas of `texfolia.toml` and of one diagnostic, by file name. */
export const jsonSchemas = {
  texfolia: {
    ...toJsonSchema(configSchema, { target: "draft-07" }),
    title: "texfolia.toml",
    description: "Configuration for the Texfolia LaTeX toolchain.",
  },
  diagnostic: {
    ...toJsonSchema(diagnosticSchema, { target: "draft-07" }),
    title: "Texfolia diagnostic",
    description:
      "One problem reported by a Texfolia toolchain tool. Lines and columns are 1-based; columns count UTF-16 code units.",
  },
};
