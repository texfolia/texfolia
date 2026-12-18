import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function StudentsPage() {
  useHead([
    { tag: "title", props: { children: "Students | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Write coursework, lab reports, and theses in LaTeX from any browser with instant cloud compilation and citation help.",
      },
    },
  ]);

  return <SiteHeader />;
}
