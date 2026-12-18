import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function PresentationsPage() {
  useHead([
    { tag: "title", props: { children: "Presentations | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Build Beamer slides and academic presentations in LaTeX with instant PDF previews and shared team workspaces.",
      },
    },
  ]);

  return <SiteHeader />;
}
