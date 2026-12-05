import { createFileRoute } from "@tanstack/react-router";

import socialImage from "#/assets/social.png";
import { pageHead } from "#/lib/head";
import { Home } from "#/routes/-components/home";

import notoSerifCss from "@fontsource-variable/noto-serif/wght.css?url";

const title = "Texfolia: the LaTeX workspace for teams and agents";
const description =
  "Edit LaTeX with your coauthors in real time, let AI agents fix errors and revise passages as diffs you review, and keep the source in GitHub or GitLab.com.";

export const Route = createFileRoute("/")({
  // Noto Serif sets the PDF preview in the hero scene. It loads here, without
  // a preload, so the editor never downloads it.
  head: () => ({
    meta: [
      ...pageHead({ title, description }).meta,
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      {
        property: "og:image",
        content: new URL(socialImage, "https://texfolia.com").href,
      },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      {
        property: "og:image:alt",
        content: "The LaTeX workspace for teams and agents",
      },
    ],
    links: [{ rel: "stylesheet", href: notoSerifCss }],
  }),
  component: Home,
});
