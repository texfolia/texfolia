import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function ThesesPage() {
  useHead([
    { tag: "title", props: { children: "Books & Theses | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Organize multi-chapter theses, dissertations, and books in LaTeX with shared bibliographies and advisor review.",
      },
    },
  ]);

  return <SiteHeader />;
}
