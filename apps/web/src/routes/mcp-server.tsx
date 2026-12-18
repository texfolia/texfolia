import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function McpPage() {
  useHead([
    { tag: "title", props: { children: "MCP Server | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Connect Claude, Cursor, or Codex to your Texfolia manuscripts through the Model Context Protocol.",
      },
    },
  ]);

  return <SiteHeader />;
}
