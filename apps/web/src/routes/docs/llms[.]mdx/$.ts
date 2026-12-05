import { createFileRoute } from "@tanstack/react-router";

import { getLLMText, source } from "#/lib/docs/source";

// A page's processed Markdown, such as /docs/llms.mdx/sharing.md.
export const Route = createFileRoute("/docs/llms.mdx/$")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const slug = params._splat?.replace(/\.md$/, "") ?? "";
        const page = source.getPage(
          slug === "index" ? [] : slug.split("/").filter(Boolean),
        );
        if (!page) return new Response("Not found", { status: 404 });
        return new Response(await getLLMText(page), {
          headers: { "Content-Type": "text/markdown; charset=utf-8" },
        });
      },
    },
  },
});
