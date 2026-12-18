import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function LspPage() {
  useHead([
    { tag: "title", props: { children: "Language Server | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Get LaTeX diagnostics, outlines, formatting, and completions in VS Code and Zed.",
      },
    },
  ]);

  return <SiteHeader />;
}
