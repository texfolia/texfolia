import { toJsonSchema } from "@valibot/to-json-schema";

import { diagnosticSchema } from "./diagnostics.js";

/**
 * The JSON Schemas generated from this package's Valibot schemas, by file
 * name. texfolia.schema.json isn't one: it's written by hand, and tested
 * against the Rust parser's fixtures.
 */
export const jsonSchemas = {
  diagnostic: {
    ...toJsonSchema(diagnosticSchema, { target: "draft-07" }),
    title: "Texfolia diagnostic",
    description:
      "One problem reported by a Texfolia toolchain tool. Lines and columns are 1-based; columns count UTF-16 code units.",
  },
};
