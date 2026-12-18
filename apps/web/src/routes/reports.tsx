import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function ReportsPage() {
  useHead([
    { tag: "title", props: { children: "Reports | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Draft technical and scientific reports with your team, track revisions, and compile publication-ready PDFs.",
      },
    },
  ]);

  return <SiteHeader />;
}
