import * as v from "valibot";

import { parseReferenceId } from "#lib/editor/latex/analysis/bibtex.ts";

export const sourceCatalogs = [
  "crossref",
  "arxiv",
  "semantic_scholar",
] as const;
export type SourceCatalog = (typeof sourceCatalogs)[number];

/** What a citation needs. Fields that a catalog does not know are left out. */
export interface Source {
  title?: string;
  authors?: string[];
  year?: number;
  type?: string;
  /** The journal, proceedings or book it appeared in. */
  venue?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  publisher?: string;
  doi?: string;
  arxiv?: string;
  isbn?: string;
  /** Where to read about it. */
  source?: string;
}

interface LookupOptions {
  signal?: AbortSignal;
  semanticScholarKey?: string;
}

const maxResults = 5;
const maxAuthors = 30;

/**
 * Looks up a work by DOI, arXiv ID or ISBN in the catalog that has it, or
 * searches the chosen catalog for anything else.
 */
export async function findSources(
  query: string,
  catalog: SourceCatalog,
  options: LookupOptions = {},
): Promise<Source[]> {
  const known = parseReferenceId(query);
  switch (known?.kind) {
    case "isbn":
      return findBook(known.id, options);
    case "arxiv":
      return searchArxiv({ id_list: known.id }, options);
    case "doi": {
      const found = await findByDoi(known.id, options);
      // Other agencies register DOIs too, mostly for data sets and preprints.
      return found ?? findPaper(`DOI:${known.id}`, options);
    }
    case undefined:
      break;
  }
  switch (catalog) {
    case "crossref":
      return searchCrossref(query, options);
    case "arxiv":
      return searchArxiv({ search_query: arxivQuery(query) }, options);
    case "semantic_scholar":
      return searchPapers(query, options);
  }
}

/** Requests one resource. Nothing is returned for one that does not exist. */
async function request(
  name: string,
  url: URL,
  { signal }: LookupOptions,
  headers?: Record<string, string>,
) {
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(url, {
    headers: { "User-Agent": "latex-editor/1.0", ...headers },
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  if (response.status === 404) return null;
  if (response.status === 429)
    throw new Error(`${name} is busy. Try another catalog, or wait a while.`);
  if (!response.ok)
    throw new Error(`${name} lookup returned HTTP ${response.status}.`);
  return response;
}

function urlOf(base: string, params: Record<string, string> = {}) {
  const url = new URL(base);
  for (const [name, value] of Object.entries(params))
    url.searchParams.set(name, value);
  return url;
}

const doiUrl = (doi: string) =>
  `https://doi.org/${encodeURIComponent(doi).replaceAll("%2F", "/")}`;

const text = v.nullish(v.string());

// Crossref: https://www.crossref.org/documentation/retrieve-metadata/rest-api/

const crossrefWork = v.object({
  title: v.nullish(v.array(v.string())),
  DOI: text,
  type: text,
  author: v.nullish(
    v.array(v.object({ given: text, family: text, name: text })),
  ),
  published: v.nullish(
    v.object({
      "date-parts": v.nullish(v.array(v.array(v.nullable(v.number())))),
    }),
  ),
  "container-title": v.nullish(v.array(v.string())),
  volume: text,
  issue: text,
  page: text,
  publisher: text,
  ISBN: v.nullish(v.array(v.string())),
});

const fromCrossref = (work: v.InferOutput<typeof crossrefWork>): Source => ({
  title: work.title?.[0],
  authors: work.author
    ?.slice(0, maxAuthors)
    .map(({ given, family, name }) =>
      family ? [given, family].filter(Boolean).join(" ") : (name ?? ""),
    )
    .filter(Boolean),
  year: work.published?.["date-parts"]?.[0]?.[0] ?? undefined,
  type: work.type ?? undefined,
  venue: work["container-title"]?.[0],
  volume: work.volume ?? undefined,
  issue: work.issue ?? undefined,
  pages: work.page ?? undefined,
  publisher: work.publisher ?? undefined,
  doi: work.DOI ?? undefined,
  isbn: work.ISBN?.[0],
  source: work.DOI ? doiUrl(work.DOI) : undefined,
});

async function findByDoi(doi: string, options: LookupOptions) {
  const response = await request(
    "Crossref",
    urlOf(`https://api.crossref.org/works/${encodeURIComponent(doi)}`),
    options,
  );
  if (!response) return null;
  const { message } = v.parse(
    v.object({ message: crossrefWork }),
    await response.json(),
  );
  return [fromCrossref(message)];
}

async function searchCrossref(query: string, options: LookupOptions) {
  const response = await request(
    "Crossref",
    urlOf("https://api.crossref.org/works", {
      "query.bibliographic": query,
      rows: String(maxResults),
    }),
    options,
  );
  if (!response) return [];
  const { message } = v.parse(
    v.object({ message: v.object({ items: v.array(crossrefWork) }) }),
    await response.json(),
  );
  return message.items.map(fromCrossref);
}

// arXiv: https://info.arxiv.org/help/api/user-manual.html

/** arXiv finds nothing for words that it does not index, such as "is". */
const unindexed = new Set(
  "all also and are but for from how into its not our over than that the their then these they this using via was were what when with you your".split(
    " ",
  ),
);

/** The exact words in order, or else every word that means something. */
function arxivQuery(query: string) {
  const words = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms = words.filter(
    (word) => word.length > 2 && !unindexed.has(word.toLowerCase()),
  );
  return [
    `all:"${words.join(" ")}"`,
    ...(terms.length
      ? [`(${terms.map((word) => `all:${word}`).join(" AND ")})`]
      : []),
  ].join(" OR ");
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const decodeXml = (value: string) =>
  value
    .replace(
      /&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi,
      (match, hex, decimal, name) =>
        hex || decimal
          ? String.fromCodePoint(Number.parseInt(hex ?? decimal, hex ? 16 : 10))
          : (entities[name] ?? match),
    )
    .replace(/\s+/g, " ")
    .trim();

/** Workers have no XML parser. An Atom feed from arXiv nests no element in itself. */
const elements = (xml: string, name: string) =>
  [
    ...xml.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([^]*?)</${name}>`, "g")),
  ].map(([, content = ""]) => content);

async function searchArxiv(
  params: Record<string, string>,
  options: LookupOptions,
): Promise<Source[]> {
  const response = await request(
    "arXiv",
    urlOf("https://export.arxiv.org/api/query", {
      ...params,
      max_results: String(maxResults),
    }),
    options,
  );
  if (!response) return [];
  return elements(await response.text(), "entry").map((entry) => {
    const one = (name: string) => {
      const [content] = elements(entry, name);
      return content === undefined ? undefined : decodeXml(content);
    };
    const id = one("id") ?? "";
    if (id.includes("/api/errors"))
      throw new Error(`arXiv lookup failed: ${one("summary") ?? "no reason"}`);
    const arxiv = id.replace(/^https?:\/\/arxiv\.org\/abs\//, "");
    const published = Number.parseInt(one("published") ?? "", 10);
    return {
      title: one("title"),
      authors: elements(entry, "name").slice(0, maxAuthors).map(decodeXml),
      year: published || undefined,
      type: "preprint",
      // How it was published since, in the author's words.
      venue: one("arxiv:journal_ref"),
      doi: one("arxiv:doi"),
      arxiv,
      source: `https://arxiv.org/abs/${arxiv}`,
    };
  });
}

// Semantic Scholar: https://api.semanticscholar.org/api-docs/graph

const paperFields =
  "title,year,venue,authors,externalIds,url,publicationTypes,journal";

const paper = v.object({
  title: text,
  year: v.nullish(v.number()),
  venue: text,
  authors: v.nullish(v.array(v.object({ name: text }))),
  externalIds: v.nullish(v.object({ DOI: text, ArXiv: text })),
  url: text,
  publicationTypes: v.nullish(v.array(v.string())),
  journal: v.nullish(v.object({ name: text, volume: text, pages: text })),
});

function fromPaper(found: v.InferOutput<typeof paper>): Source {
  const doi = found.externalIds?.DOI ?? undefined;
  return {
    title: found.title ?? undefined,
    authors: found.authors
      ?.slice(0, maxAuthors)
      .flatMap(({ name }) => name ?? []),
    year: found.year ?? undefined,
    type: found.publicationTypes?.[0],
    venue: found.venue || found.journal?.name || undefined,
    volume: found.journal?.volume?.trim() || undefined,
    pages: found.journal?.pages?.replace(/\s+/g, "") || undefined,
    doi,
    arxiv: found.externalIds?.ArXiv ?? undefined,
    source: doi ? doiUrl(doi) : (found.url ?? undefined),
  };
}

const semanticScholar = (
  path: string,
  params: Record<string, string>,
  options: LookupOptions,
) =>
  request(
    "Semantic Scholar",
    urlOf(`https://api.semanticscholar.org/graph/v1/${path}`, {
      ...params,
      fields: paperFields,
    }),
    options,
    options.semanticScholarKey
      ? { "x-api-key": options.semanticScholarKey }
      : undefined,
  );

async function findPaper(id: string, options: LookupOptions) {
  const response = await semanticScholar(
    `paper/${encodeURIComponent(id)}`,
    {},
    options,
  );
  return response ? [fromPaper(v.parse(paper, await response.json()))] : [];
}

async function searchPapers(query: string, options: LookupOptions) {
  const response = await semanticScholar(
    "paper/search",
    // Terms with a hyphen match nothing there.
    { query: query.replaceAll("-", " "), limit: String(maxResults) },
    options,
  );
  if (!response) return [];
  const { data } = v.parse(
    v.object({ data: v.nullish(v.array(paper)) }),
    await response.json(),
  );
  return (data ?? []).map(fromPaper);
}

// Open Library: https://openlibrary.org/dev/docs/api/books

const named = v.nullish(v.array(v.object({ name: v.string() })));
const book = v.object({
  title: text,
  subtitle: text,
  authors: named,
  publishers: named,
  publish_date: text,
});

async function findBook(
  isbn: string,
  options: LookupOptions,
): Promise<Source[]> {
  const key = `ISBN:${isbn}`;
  const response = await request(
    "Open Library",
    urlOf("https://openlibrary.org/api/books", {
      bibkeys: key,
      jscmd: "data",
      format: "json",
    }),
    options,
  );
  if (!response) return [];
  const books = v.parse(v.record(v.string(), book), await response.json());
  const found = books[key];
  if (!found) return [];
  const year = /\b\d{4}\b/.exec(found.publish_date ?? "")?.[0];
  return [
    {
      title: [found.title, found.subtitle].filter(Boolean).join(": "),
      authors: found.authors?.slice(0, maxAuthors).map(({ name }) => name),
      year: year ? Number(year) : undefined,
      type: "book",
      publisher: found.publishers?.map(({ name }) => name).join(", "),
      isbn,
      source: `https://openlibrary.org/isbn/${isbn}`,
    },
  ];
}
