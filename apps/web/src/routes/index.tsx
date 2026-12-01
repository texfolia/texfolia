import notoSerifLatin from "@fontsource-variable/noto-serif/files/noto-serif-latin-wght-normal.woff2?url";
import { createFileRoute } from "@tanstack/react-router";

import { pageHead } from "#/lib/head";
import { Home } from "#/routes/-components/home";

import notoSerifCss from "@fontsource-variable/noto-serif/wght.css?url";

export const Route = createFileRoute("/")({
  // Noto Serif is the landing page's display face only, so it loads here and
  // the editor never downloads it.
  head: () => ({
    ...pageHead({ title: "Space for your next great paper | Texfolia" }),
    links: [
      {
        rel: "preload",
        href: notoSerifLatin,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      { rel: "stylesheet", href: notoSerifCss },
    ],
  }),
  component: Home,
});
