import notoSerifLatin from "@fontsource-variable/noto-serif/files/noto-serif-latin-wght-normal.woff2?url";
import { createFileRoute } from "@tanstack/react-router";
import type { LinkHTMLAttributes } from "react";

import { pageHead } from "#/lib/head";
import { Home } from "#/routes/-components/home";
import {
  heroPreloads,
  landscapeSocial,
} from "#/routes/-components/home/hero-art";

import heroCss from "./-components/home/hero.css?raw";
import notoSerifCss from "@fontsource-variable/noto-serif/wght.css?url";

const title = "Collaborative LaTeX for teams | Texfolia";
const description =
  "Write LaTeX together in real time. Share projects with your team, keep source in your Git repository, and review edits from an AI agent.";

export const Route = createFileRoute("/")({
  // Noto Serif is the landing page's display face only, so it loads here and
  // the editor never downloads it.
  head: () => ({
    meta: [
      ...pageHead({ title, description }).meta,
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      {
        property: "og:image",
        content: new URL(landscapeSocial, "https://texfolia.com").href,
      },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "675" },
      {
        property: "og:image:alt",
        content:
          "A painted alpine valley with slate-blue ridges and indigo irises",
      },
    ],
    links: [
      ...heroPreloads.map<LinkHTMLAttributes<HTMLLinkElement>>(
        ({ media, avif }) => ({
          rel: "preload",
          as: "image",
          type: "image/avif",
          media,
          imageSrcSet: avif,
          imageSizes: "100vw",
          fetchPriority: "high",
        }),
      ),
      {
        rel: "preload",
        href: notoSerifLatin,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      { rel: "stylesheet", href: notoSerifCss },
    ],
    styles: [{ children: heroCss }],
  }),
  component: Home,
});
