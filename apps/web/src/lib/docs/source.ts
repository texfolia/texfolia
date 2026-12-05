import { type InferPageType, llms, loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";

export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    async: true,
    postprocess: { includeProcessedMarkdown: true },
  },
});

export const source = loader({
  baseUrl: "/docs",
  source: docs.toFumadocsSource(),
});

type DocsPage = InferPageType<typeof source>;

/** Where a page's Markdown is served, for /docs/llms.txt and agents. */
export function markdownUrl(url: string) {
  const slug = url.replace(/^\/docs\/?/, "");
  return `/docs/llms.mdx/${slug || "index"}.md`;
}

export async function getLLMText(page: DocsPage) {
  const processed = await page.data.getText("processed");
  return `# ${page.data.title} (${page.url})\n\n${processed}`;
}

export const docsLlms = llms(source, {
  renderPage: getLLMText,
  renderUrl: (item) => markdownUrl(item.url),
});
