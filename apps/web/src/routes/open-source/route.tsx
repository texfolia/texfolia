import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { OpenSource } from "#/routes/open-source/-components/open-source";

export const Route = createFileRoute("/open-source")({
  head: () =>
    pageHead({
      title: "Open source | Texfolia",
      description:
        "Texfolia's web app, compiler, and LaTeX toolchain are MIT-licensed on GitHub. Use the formatter, linter, language server, and agent skills on their own.",
    }),
  component: OpenSource,
});
