import { toolDefinition } from "@tanstack/ai";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import { findSources, sourceCatalogs } from "#lib/server/research.ts";

export const scholarlyLookup = toolDefinition({
  name: "scholarly_lookup",
  description:
    "Find scholarly sources and their citation metadata. Look up one work by its DOI, arXiv ID or ISBN, or search by title, author or topic: Crossref (the default) for published work, arXiv for preprints, Semantic Scholar across fields. Send a bibliographic query, never unpublished manuscript text.",
  inputSchema: toStandardJsonSchema(
    v.object({
      query: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
      catalog: v.optional(v.picklist(sourceCatalogs)),
    }),
  ),
}).server(({ query, catalog }, ctx) =>
  findSources(query, catalog ?? "crossref", {
    signal: ctx?.abortSignal,
    semanticScholarKey: env.SEMANTIC_SCHOLAR_API_KEY,
  }),
);
