import * as v from "valibot";

import { parseReferenceId } from "#/lib/editor/latex/analysis/bibtex";
import { lookupReference, userAgent } from "#/lib/references/references.server";

export type ScholarlySource = "crossref" | "arxiv" | "semantic-scholar";

export type ScholarlyPaper = {
  title: string;
  authors: string[];
  year?: number;
  venue?: string;
  doi?: string;
  arxivId?: string;
  url: string;
  abstract?: string;
};

const searchTimeoutMs = 8_000;
const maxResponseBytes = 1024 * 1024;
const maxAbstractChars = 800;

function stripTags(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value: string | undefined, max: number) {
  if (!value) return undefined;
  const cleaned = stripTags(value);
  if (!cleaned) return undefined;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

async function readBoundedText(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxResponseBytes) {
      await reader.cancel();
      throw new Error("Scholarly search response exceeded size limit.");
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch,
  signal?: AbortSignal,
) {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), searchTimeoutMs);
  try {
    return await fetcher(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

const crossrefResponseSchema = v.looseObject({
  message: v.optional(
    v.looseObject({
      items: v.optional(
        v.array(
          v.looseObject({
            title: v.optional(v.array(v.string())),
            DOI: v.optional(v.string()),
            URL: v.optional(v.string()),
            abstract: v.optional(v.string()),
            "container-title": v.optional(v.array(v.string())),
            author: v.optional(
              v.array(
                v.looseObject({
                  given: v.optional(v.string()),
                  family: v.optional(v.string()),
                  name: v.optional(v.string()),
                }),
              ),
            ),
            issued: v.optional(
              v.looseObject({
                "date-parts": v.optional(v.array(v.array(v.number()))),
              }),
            ),
          }),
        ),
      ),
    }),
  ),
});

export function parseCrossrefResults(payload: unknown): ScholarlyPaper[] {
  const parsed = v.safeParse(crossrefResponseSchema, payload);
  if (!parsed.success) return [];
  const items = parsed.output.message?.items ?? [];
  const results: ScholarlyPaper[] = [];
  for (const item of items) {
    const title = truncate(item.title?.[0], 300);
    if (!title) continue;
    const doi = item.DOI?.trim();
    const url =
      item.URL?.trim() ||
      (doi ? `https://doi.org/${encodeURIComponent(doi)}` : "");
    if (!url) continue;
    const authors = (item.author ?? [])
      .map((a) => [a.given, a.family].filter(Boolean).join(" ") || a.name || "")
      .filter(Boolean)
      .slice(0, 8);
    const year = item.issued?.["date-parts"]?.[0]?.[0];
    results.push({
      title,
      authors,
      ...(typeof year === "number" ? { year } : {}),
      ...(item["container-title"]?.[0]
        ? { venue: truncate(item["container-title"][0], 200) }
        : {}),
      ...(doi ? { doi } : {}),
      url,
      ...(item.abstract
        ? { abstract: truncate(item.abstract, maxAbstractChars) }
        : {}),
    });
  }
  return results;
}

export function parseArxivAtom(xml: string): ScholarlyPaper[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  const results: ScholarlyPaper[] = [];
  for (const entry of entries) {
    const rawTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(entry)?.[1];
    const title = truncate(rawTitle, 300);
    const rawId = /<id[^>]*>([\s\S]*?)<\/id>/i.exec(entry)?.[1]?.trim();
    if (!title || !rawId) continue;
    const arxivMatch = /arxiv\.org\/abs\/([^\s<]+)/i.exec(rawId);
    const arxivId = arxivMatch?.[1]?.replace(/v\d+$/i, "");
    const authors = [...entry.matchAll(/<name[^>]*>([\s\S]*?)<\/name>/gi)]
      .map((m) => stripTags(m[1] ?? ""))
      .filter(Boolean)
      .slice(0, 8);
    const published = /<published[^>]*>(\d{4})/i.exec(entry)?.[1];
    const year = published ? Number(published) : undefined;
    const summary = /<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(entry)?.[1];
    const doi = /<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/i
      .exec(entry)?.[1]
      ?.trim();
    results.push({
      title,
      authors,
      ...(Number.isFinite(year) ? { year } : {}),
      venue: "arXiv",
      ...(doi ? { doi } : {}),
      ...(arxivId ? { arxivId } : {}),
      url: arxivId ? `https://arxiv.org/abs/${arxivId}` : rawId,
      ...(summary ? { abstract: truncate(summary, maxAbstractChars) } : {}),
    });
  }
  return results;
}

const semanticScholarSchema = v.looseObject({
  data: v.optional(
    v.array(
      v.looseObject({
        title: v.optional(v.string()),
        year: v.optional(v.nullable(v.number())),
        venue: v.optional(v.nullable(v.string())),
        url: v.optional(v.nullable(v.string())),
        abstract: v.optional(v.nullable(v.string())),
        authors: v.optional(
          v.array(v.looseObject({ name: v.optional(v.string()) })),
        ),
        externalIds: v.optional(
          v.looseObject({
            DOI: v.optional(v.nullable(v.string())),
            ArXiv: v.optional(v.nullable(v.string())),
          }),
        ),
      }),
    ),
  ),
});

export function parseSemanticScholarResults(
  payload: unknown,
): ScholarlyPaper[] {
  const parsed = v.safeParse(semanticScholarSchema, payload);
  if (!parsed.success) return [];
  const results: ScholarlyPaper[] = [];
  for (const item of parsed.output.data ?? []) {
    const title = truncate(item.title, 300);
    if (!title) continue;
    const doi = item.externalIds?.DOI?.trim() || undefined;
    const arxivId = item.externalIds?.ArXiv?.trim() || undefined;
    const url =
      item.url?.trim() ||
      (doi
        ? `https://doi.org/${encodeURIComponent(doi)}`
        : arxivId
          ? `https://arxiv.org/abs/${arxivId}`
          : "");
    if (!url) continue;
    results.push({
      title,
      authors: (item.authors ?? [])
        .map((a) => a.name?.trim() ?? "")
        .filter(Boolean)
        .slice(0, 8),
      ...(typeof item.year === "number" ? { year: item.year } : {}),
      ...(item.venue ? { venue: truncate(item.venue, 200) } : {}),
      ...(doi ? { doi } : {}),
      ...(arxivId ? { arxivId } : {}),
      url,
      ...(item.abstract
        ? { abstract: truncate(item.abstract, maxAbstractChars) }
        : {}),
    });
  }
  return results;
}

export async function searchScholarly({
  query,
  source = "crossref",
  limit = 5,
  fetcher = fetch,
  signal,
}: {
  query: string;
  source?: ScholarlySource;
  limit?: number;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
}): Promise<{
  source: ScholarlySource;
  query: string;
  results: ScholarlyPaper[];
}> {
  const rows = Math.min(Math.max(1, Math.trunc(limit) || 5), 10);
  const headers = { "User-Agent": userAgent };
  if (source === "arxiv") {
    const params = new URLSearchParams({
      search_query: `all:${query}`,
      start: "0",
      max_results: String(rows),
    });
    const response = await fetchWithTimeout(
      `https://export.arxiv.org/api/query?${params.toString()}`,
      { headers },
      fetcher,
      signal,
    );
    if (!response.ok)
      throw new Error(`arXiv search failed (${response.status}).`);
    return {
      source,
      query,
      results: parseArxivAtom(await readBoundedText(response)),
    };
  }
  if (source === "semantic-scholar") {
    const params = new URLSearchParams({
      query,
      limit: String(rows),
      fields: "title,authors,year,venue,url,abstract,externalIds",
    });
    const response = await fetchWithTimeout(
      `https://api.semanticscholar.org/graph/v1/paper/search?${params.toString()}`,
      { headers: { ...headers, Accept: "application/json" } },
      fetcher,
      signal,
    );
    if (!response.ok)
      throw new Error(`Semantic Scholar search failed (${response.status}).`);
    return {
      source,
      query,
      results: parseSemanticScholarResults(
        JSON.parse(await readBoundedText(response)),
      ),
    };
  }
  const params = new URLSearchParams({
    query,
    rows: String(rows),
    select: "title,author,issued,container-title,DOI,URL,abstract",
  });
  const response = await fetchWithTimeout(
    `https://api.crossref.org/works?${params.toString()}`,
    { headers: { ...headers, Accept: "application/json" } },
    fetcher,
    signal,
  );
  if (!response.ok)
    throw new Error(`Crossref search failed (${response.status}).`);
  return {
    source: "crossref",
    query,
    results: parseCrossrefResults(JSON.parse(await readBoundedText(response))),
  };
}

export async function resolveReference({
  identifier,
  fetcher = fetch,
}: {
  identifier: string;
  fetcher?: typeof fetch;
}) {
  const parsed = parseReferenceId(identifier);
  if (!parsed)
    throw new Error(
      "Enter a valid DOI (e.g. 10.1000/xyz), arXiv ID (e.g. 2301.00001), or ISBN.",
    );
  const result = await lookupReference(parsed, fetcher);
  const url =
    parsed.kind === "doi"
      ? `https://doi.org/${encodeURIComponent(parsed.id)}`
      : parsed.kind === "arxiv"
        ? `https://arxiv.org/abs/${parsed.id}`
        : `https://openlibrary.org/isbn/${parsed.id}`;
  return {
    kind: parsed.kind,
    identifier: parsed.id,
    url,
    key: result.key,
    bibtex: result.bibtex,
  };
}
