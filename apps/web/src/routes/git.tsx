import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function GitPage() {
  useHead([
    { tag: "title", props: { children: "Git Sync | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Sync your LaTeX projects with GitHub and GitLab, review diffs before committing, and work across branches.",
      },
    },
  ]);

  return <SiteHeader />;
}
