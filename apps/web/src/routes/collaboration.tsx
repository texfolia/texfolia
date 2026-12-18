import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function CollaborationPage() {
  useHead([
    { tag: "title", props: { children: "Collaboration | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Co-edit LaTeX documents in real time, review suggested changes, and share read-only links with reviewers.",
      },
    },
  ]);

  return <SiteHeader />;
}
