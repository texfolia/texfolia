import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function CompileApiPage() {
  useHead([
    { tag: "title", props: { children: "Compile API | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Automate LaTeX PDF builds over HTTP from CI pipelines and custom scripts.",
      },
    },
  ]);

  return <SiteHeader />;
}
