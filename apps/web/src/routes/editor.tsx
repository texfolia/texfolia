import { useHead } from "@solidjs/web";

import { SiteHeader } from "~/components/site-header";

export default function EditorPage() {
  useHead([
    { tag: "title", props: { children: "Editor | Texfolia" } },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Write LaTeX in a keyboard-first editor with a live PDF preview, SyncTeX, and instant diagnostics.",
      },
    },
  ]);

  return <SiteHeader />;
}
