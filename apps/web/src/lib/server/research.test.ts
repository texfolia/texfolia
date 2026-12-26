import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";

import { findSources } from "./research";

const fetching = spyOn(globalThis, "fetch");
beforeEach(() => void fetching.mockReset());
afterAll(() => fetching.mockRestore());

const answer = (body: unknown, status = 200) =>
  fetching.mockResolvedValueOnce(
    typeof body === "string"
      ? new Response(body, { status })
      : Response.json(body, { status }),
  );
const requested = (call = 0) =>
  new URL(fetching.mock.calls[call]?.[0] as string | URL);

const entry = `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns="http://www.w3.org/2005/Atom">
  <id>https://arxiv.org/api/query</id>
  <title>arXiv Query</title>
  <entry>
    <id>http://arxiv.org/abs/hep-th/9711200v3</id>
    <title>The Large N Limit &amp;
  Supergravity</title>
    <published>1997-11-27T23:53:13Z</published>
    <arxiv:journal_ref>Adv.Theor.Math.Phys.2:231-252,1998</arxiv:journal_ref>
    <author><name>Juan M. Maldacena</name><arxiv:affiliation>Harvard</arxiv:affiliation></author>
    <author><name>Zo&#xEB; Doe</name></author>
    <arxiv:doi>10.1023/A:1026654312961</arxiv:doi>
  </entry>
</feed>`;

describe("looking up a work", () => {
  test("a DOI comes from Crossref with what a citation needs", async () => {
    answer({
      message: {
        title: ["Deep learning"],
        DOI: "10.1038/nature14539",
        type: "journal-article",
        author: [{ given: "Yann", family: "LeCun" }, { name: "A Group" }],
        published: { "date-parts": [[2015, 5, 27]] },
        "container-title": ["Nature"],
        volume: "521",
        issue: "7553",
        page: "436-444",
        publisher: "Springer",
      },
    });
    expect(
      await findSources("https://doi.org/10.1038/nature14539", "arxiv"),
    ).toEqual([
      {
        title: "Deep learning",
        authors: ["Yann LeCun", "A Group"],
        year: 2015,
        type: "journal-article",
        venue: "Nature",
        volume: "521",
        issue: "7553",
        pages: "436-444",
        publisher: "Springer",
        doi: "10.1038/nature14539",
        isbn: undefined,
        source: "https://doi.org/10.1038/nature14539",
      },
    ]);
    expect(requested().href).toBe(
      "https://api.crossref.org/works/10.1038%2Fnature14539",
    );
  });

  test("a DOI that Crossref lacks is looked up in Semantic Scholar", async () => {
    answer("Resource not found.", 404);
    answer({
      title: "A data set",
      year: 2020,
      venue: "",
      authors: [{ name: "A. Author" }],
      externalIds: { DOI: "10.5281/zenodo.1" },
      url: "https://www.semanticscholar.org/paper/x",
      publicationTypes: null,
      journal: null,
    });
    const [found] = await findSources("10.5281/zenodo.1", "crossref", {
      semanticScholarKey: "key",
    });
    expect(found).toMatchObject({ title: "A data set", year: 2020 });
    expect(requested(1).pathname).toBe(
      "/graph/v1/paper/DOI%3A10.5281%2Fzenodo.1",
    );
    expect(fetching.mock.calls[1]?.[1]?.headers).toMatchObject({
      "x-api-key": "key",
    });
  });

  test("an arXiv ID comes from arXiv", async () => {
    answer(entry);
    expect(await findSources("arXiv:hep-th/9711200", "crossref")).toEqual([
      {
        title: "The Large N Limit & Supergravity",
        authors: ["Juan M. Maldacena", "Zoë Doe"],
        year: 1997,
        type: "preprint",
        venue: "Adv.Theor.Math.Phys.2:231-252,1998",
        doi: "10.1023/A:1026654312961",
        arxiv: "hep-th/9711200v3",
        source: "https://arxiv.org/abs/hep-th/9711200v3",
      },
    ]);
    expect(requested().searchParams.get("id_list")).toBe("hep-th/9711200");
  });

  test("an ISBN comes from Open Library, whether or not it is there", async () => {
    answer({
      "ISBN:9780262033848": {
        title: "Introduction to Algorithms",
        authors: [{ name: "Thomas H. Cormen" }],
        publishers: [{ name: "The MIT Press" }],
        publish_date: "July 31, 2009",
      },
    });
    expect(await findSources("978-0-262-03384-8", "crossref")).toEqual([
      {
        title: "Introduction to Algorithms",
        authors: ["Thomas H. Cormen"],
        year: 2009,
        type: "book",
        publisher: "The MIT Press",
        isbn: "9780262033848",
        source: "https://openlibrary.org/isbn/9780262033848",
      },
    ]);
    answer({});
    expect(await findSources("9780262033848", "crossref")).toEqual([]);
  });
});

describe("searching a catalog", () => {
  test("arXiv is asked for the phrase or for the words it indexes", async () => {
    answer("<feed></feed>");
    expect(await findSources("Attention is all you need", "arxiv")).toEqual([]);
    expect(requested().searchParams.get("search_query")).toBe(
      'all:"Attention is all you need" OR (all:Attention AND all:need)',
    );
  });

  test("Semantic Scholar needs no key and answers without results", async () => {
    answer({ total: 0, offset: 0 });
    expect(
      await findSources("self-supervised learning", "semantic_scholar"),
    ).toEqual([]);
    expect(requested().searchParams.get("query")).toBe(
      "self supervised learning",
    );
    expect(fetching.mock.calls[0]?.[1]?.headers).not.toHaveProperty(
      "x-api-key",
    );
  });

  test("a busy catalog says so", async () => {
    answer({ message: "Too Many Requests" }, 429);
    await expect(findSources("graphs", "semantic_scholar")).rejects.toThrow(
      "Semantic Scholar is busy",
    );
  });

  test("an arXiv error is not a result", async () => {
    answer(
      "<feed><entry><id>http://arxiv.org/api/errors#x</id><summary>bad query</summary></entry></feed>",
    );
    await expect(findSources("graphs", "arxiv")).rejects.toThrow("bad query");
  });
});
