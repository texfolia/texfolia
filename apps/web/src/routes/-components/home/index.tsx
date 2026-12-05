import { IconArrowRight } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";

import { Page } from "#/components/page";
import { linkButton } from "#/lib/link-button";

import { Chapters } from "./chapters";
import { Hero } from "./hero";
import { Plans } from "./plans";

export function Home() {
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
