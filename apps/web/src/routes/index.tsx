import { IconArrowRight } from "@tabler/icons-react";
import { createFileRoute, Link } from "@tanstack/react-router";

import socialImage from "#/assets/social.png";
import { Chapters } from "#/components/home/chapters";
import { Hero } from "#/components/home/hero";
import { Plans } from "#/components/home/plans";
import { Page } from "#/components/page";
import { pageHead } from "#/lib/head";
import { linkButton } from "#/lib/link-button";

import notoSerifCss from "@fontsource-variable/noto-serif/wght.css?url";

function Home() {
  return (
    <Page>
      <main
        id="main-content"
        tabIndex={-1}
        className="scroll-mt-(--site-header-height)"
      >
        <Hero />
        <section aria-label="About Texfolia">
          <p className="mx-auto w-full max-w-7xl px-5 py-20 text-[clamp(1.5rem,3vw,2.25rem)] leading-[1.2] font-medium tracking-[-0.022em] text-balance sm:px-8 sm:py-28 lg:py-32 [&>span]:block lg:[&>span]:max-w-[22em]">
            <span>
              Papers are team projects now.{" "}
              <span className="text-muted-foreground">
                Coauthors, reviewers, and AI agents all touch the source.
                Texfolia gives them one LaTeX project to work in, with every
                change visible and the history in your own Git repository.
              </span>
            </span>
          </p>
        </section>
        <Chapters />
        <Plans />
        <section aria-labelledby="start-heading" className="border-t">
          <div className="mx-auto flex w-full max-w-7xl flex-col items-start gap-8 px-5 py-24 sm:px-8 sm:py-32 lg:py-40">
            <h2
              id="start-heading"
              className="text-[clamp(2.25rem,5vw,3.75rem)] leading-[1.02] font-medium tracking-[-0.032em]"
            >
              Write your next paper
              <br />
              <span className="text-muted-foreground">in Texfolia</span>
            </h2>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link to="/login" className={linkButton()}>
                Start for free
              </Link>
              <Link
                to="/templates"
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
              >
                Browse templates
                <IconArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>
    </Page>
  );
}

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
