import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function ResearchPage() {
  useHead([
    { tag: "title", props: { children: "Research | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Write research papers with coauthors and AI agents, verify citations, and review every LaTeX change in the source.",
      },
    },
  ]);

  return <SiteHeader />;
}
