import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function TeamsPage() {
  useHead([
    { tag: "title", props: { children: "Labs & Teams | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Share compile hours, templates, and manuscripts across your research lab or organization with role-based permissions.",
      },
    },
  ]);

  return <SiteHeader />;
}
