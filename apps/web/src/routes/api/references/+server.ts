import { error, json } from "@sveltejs/kit";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url, locals }) => {
  if (!locals.user) throw error(401, "Unauthorized");
  const q = url.searchParams.get("q")?.trim();
  if (!q) throw error(400, "Query or DOI required");

  const res = await fetch(
    `https://api.crossref.org/works?rows=5&query=${encodeURIComponent(q)}`,
    { headers: { "User-Agent": "Texfolia/1.0 (https://texfolia.com)" } },
  );
  if (!res.ok) throw error(502, "Reference lookup failed");

  const payload = (await res.json()) as {
    message?: {
      items?: {
        DOI?: string;
        title?: string[];
        author?: { given?: string; family?: string }[];
        published?: { "date-parts"?: number[][] };
        "container-title"?: string[];
      }[];
    };
  };

  const items = (payload.message?.items ?? []).map((item) => {
    const title = item.title?.[0] ?? "Untitled";
    const authors = (item.author ?? [])
      .map((a) => [a.given, a.family].filter(Boolean).join(" "))
      .join(" and ");
    const year = item.published?.["date-parts"]?.[0]?.[0] ?? "";
    const journal = item["container-title"]?.[0] ?? "";
    const firstLast = (item.author?.[0]?.family ?? "ref")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const key = `${firstLast}${year}`;
    const bibtex = `@article{${key},\n  author = {${authors}},\n  title = {${title}},\n  journal = {${journal}},\n  year = {${year}},\n  doi = {${item.DOI ?? ""}}\n}`;
    return { key, title, authors, year, doi: item.DOI ?? "", bibtex };
  });

  return json({ items });
};
