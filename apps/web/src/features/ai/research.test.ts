import { describe, expect, test } from "bun:test";

import {
  parseArxivAtom,
  parseCrossrefResults,
  parseSemanticScholarResults,
  resolveReference,
  searchScholarly,
} from "./research.server";

describe("scholarly search parsers", () => {
  test("parses Crossref works with authors, year, DOI, and stripped abstract", () => {
    const papers = parseCrossrefResults({
      message: {
        items: [
          {
            title: ["Attention Is All You Need"],
            author: [
              { given: "Ashish", family: "Vaswani" },
              { name: "Google Brain" },
            ],
            issued: { "date-parts": [[2017]] },
            "container-title": ["NeurIPS"],
            DOI: "10.48550/arXiv.1706.03762",
            abstract: "<jats:p>We propose the Transformer.</jats:p>",
          },
        ],
      },
    });

    expect(papers).toEqual([
      {
        title: "Attention Is All You Need",
        authors: ["Ashish Vaswani", "Google Brain"],
        year: 2017,
        venue: "NeurIPS",
        doi: "10.48550/arXiv.1706.03762",
        url: "https://doi.org/10.48550%2FarXiv.1706.03762",
        abstract: "We propose the Transformer.",
      },
    ]);
  });

  test("parses arXiv Atom entries with canonical ID and URL", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/1706.03762v7</id>
    <published>2017-06-12T17:57:34Z</published>
    <title>Attention Is All You Need</title>
    <summary>The dominant sequence transduction models...</summary>
    <author><name>Ashish Vaswani</name></author>
    <arxiv:doi>10.48550/arXiv.1706.03762</arxiv:doi>
  </entry>
</feed>`;

    expect(parseArxivAtom(xml)).toEqual([
      {
        title: "Attention Is All You Need",
        authors: ["Ashish Vaswani"],
        year: 2017,
        venue: "arXiv",
        doi: "10.48550/arXiv.1706.03762",
        arxivId: "1706.03762",
        url: "https://arxiv.org/abs/1706.03762",
        abstract: "The dominant sequence transduction models...",
      },
    ]);
  });

  test("parses Semantic Scholar paper search payloads", () => {
    const papers = parseSemanticScholarResults({
      data: [
        {
          title: "LaTeX: A Document Preparation System",
          year: 1994,
          venue: "Addison-Wesley",
          authors: [{ name: "Leslie Lamport" }],
          externalIds: { DOI: "10.1000/lamport" },
          url: "https://www.semanticscholar.org/paper/123",
        },
      ],
    });

    expect(papers).toEqual([
      {
        title: "LaTeX: A Document Preparation System",
        authors: ["Leslie Lamport"],
        year: 1994,
        venue: "Addison-Wesley",
        doi: "10.1000/lamport",
        url: "https://www.semanticscholar.org/paper/123",
      },
    ]);
  });
});

describe("scholarly search and reference lookup", () => {
  test("searchScholarly routes to the requested provider", async () => {
    const requested: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return Response.json({
        message: {
          items: [
            {
              title: ["TeX Typesetting"],
              DOI: "10.1000/tex",
            },
          ],
        },
      });
    }) as unknown as typeof fetch;

    const result = await searchScholarly({
      query: "TeX typesetting",
      source: "crossref",
      limit: 3,
      fetcher,
    });

    expect(requested[0]).toContain("api.crossref.org/works");
    expect(result.results).toHaveLength(1);
    expect(result.results[0]?.doi).toBe("10.1000/tex");
  });

  test("resolveReference rejects malformed identifiers", async () => {
    await expect(
      resolveReference({ identifier: "not-a-doi-or-arxiv" }),
    ).rejects.toThrow("valid DOI");
  });
});
