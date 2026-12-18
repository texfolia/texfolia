import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function AgentPage() {
  useHead([
    { tag: "title", props: { children: "AI Agent | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Ask an agent to revise sections, check citations, and propose LaTeX edits you can review in the source.",
      },
    },
  ]);

  return <SiteHeader />;
}
