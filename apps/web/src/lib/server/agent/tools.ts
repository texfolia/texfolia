import { toolDefinition } from "@tanstack/ai";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

const crossrefWork = v.object({
  title: v.optional(v.array(v.string())),
  DOI: v.optional(v.string()),
  author: v.optional(v.array(v.object({ family: v.optional(v.string()) }))),
  published: v.optional(
    v.object({
      "date-parts": v.optional(v.array(v.array(v.nullable(v.number())))),
    }),
  ),
});

export const scholarlyLookup = toolDefinition({
  name: "scholarly_lookup",
  description:
    "Find scholarly citations by title or DOI. Send a bibliographic query, never unpublished manuscript text.",
  inputSchema: toStandardJsonSchema(
    v.object({
      query: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
    }),
  ),
}).server(async ({ query }, ctx) => {
  const doi = query.trim().replace(/^https:\/\/doi\.org\//i, "");
  const byDoi = /^10\.\d{4,9}\/[!-~]+$/.test(doi);
  const url = new URL(
    byDoi
      ? `https://api.crossref.org/works/${encodeURIComponent(doi)}`
      : "https://api.crossref.org/works",
  );
  if (!byDoi) {
    url.searchParams.set("query.bibliographic", query);
    url.searchParams.set("rows", "5");
  }
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(url, {
    signal: ctx?.abortSignal
      ? AbortSignal.any([timeout, ctx.abortSignal])
      : timeout,
  });
  if (!response.ok)
    throw new Error(`Crossref lookup returned HTTP ${response.status}`);
  const { message } = v.parse(
    v.object({
      message: v.union([
        v.object({ items: v.array(crossrefWork) }),
        crossrefWork,
      ]),
    }),
    await response.json(),
  );
  return ("items" in message ? message.items : [message]).map((work) => ({
    title: work.title?.[0],
    source: work.DOI
      ? `https://doi.org/${encodeURIComponent(work.DOI).replace("%2F", "/")}`
      : undefined,
    year: work.published?.["date-parts"]?.[0]?.[0],
    authors: work.author?.slice(0, 8).map((person) => person.family),
  }));
});
